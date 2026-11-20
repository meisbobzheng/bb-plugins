import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import type { z } from "zod";
import { checkFlow } from "./flows.js";
import { isGroup, type Topology } from "./graph.js";
import { draftSchema, forkDraftSchema } from "./schema.js";
import type { FlowItem, NetFlow } from "./types.js";

export interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (command: string, args: readonly string[], options: { stdin: string; timeoutMs: number }) => Promise<CommandResult>;

export const spawnRunner: CommandRunner = (command, args, { stdin, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`claude did not answer within ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (error) => (clearTimeout(timer), reject(error)));
    child.on("close", (code) => (clearTimeout(timer), resolve({ code, stdout, stderr })));
    child.stdin.end(stdin);
  });

export const SYSTEM_PROMPT = [
  "You write 3GPP call flows as JSON for an interactive network map that animates each step.",
  "Use only the node ids and interfaces in the catalog the message lists, and follow the procedures in the 3GPP specifications exactly: real message names, real IEs, the right order.",
  "Cite a spec clause only when you are sure of it; otherwise leave `spec` out.",
  "Reply with one JSON object in a ```json fenced block and nothing else.",
].join(" ");

const FORMAT = `Step object: { "from": node id, "to": node id, "message": exact message name, "interface"?: reference point such as "N11" when it isn't the link's own label, "protocol"?: such as "NAS-MM" or "HTTP/2 SBI", "via"?: node ids the message is carried through, "note": 1-2 plain sentences on what happens and why, "ies"?: 2-5 key IEs or AVPs, "spec"?: "TS 23.502 §4.2.2.2.2", "state"?: UE state the step changes, "timers"?: { "start"?: ["T3510"], "stop"?: ["T3510"] } }.
Fork object, for genuinely different outcomes (at most 3 per flow): { "fork": "question?", "branches": [{ "label": "short label", "steps": [...] }, ...2-4 branches] }. Items after a fork continue every branch.
UE state keys: 5G "RRC", "RM", "CM", "5G-GUTI", "PDU session", "SMS"; 4G "RRC", "EMM", "ECM", "GUTI", "Default bearer", "Dedicated bearer"; IMS "IMS", "Call". An empty string clears a key. Timers are UE NAS timers.
Rules: from, to and via are leaf node ids, never group ids. Each step needs a link between its two ends, or both ends on the 5GC SBI bus, or a via chain whose every hop has a link. NAS between the UE and the AMF or MME, and SIP between the UE and the P-CSCF, use the logical links; set "via" for Gm over 5G to ["gnb", "upf"].`;

export function catalogText(topology: Topology): string {
  const lines = ["Nodes, by group:"];
  const describe = (id: string, indent: string) => {
    const node = topology.nodes.get(id);
    if (node === undefined) return;
    if (isGroup(topology, id)) {
      lines.push(`${indent}[group ${id}] ${node.label}: ${node.sub}`);
      for (const child of topology.children.get(id) ?? []) describe(child, `${indent}  `);
    } else {
      lines.push(`${indent}${id}: ${node.label} (${node.sub}). ${node.summary}`);
    }
  };
  for (const id of topology.children.get("") ?? []) describe(id, "");
  const bus = [...topology.bus.keys()];
  lines.push("", `5GC SBI bus: any two of ${bus.join(", ")} may exchange SBI messages (protocol HTTP/2 SBI; set interface to the reference point, e.g. N8, N11, N12).`, "", "Links (a -- b: label, protocol, plane):");
  for (const link of topology.network.links) {
    const via = link.via === undefined ? "" : `, logical, carried via ${link.via.join(" → ")}`;
    lines.push(`${link.a} -- ${link.b}: ${link.label}, ${link.protocol}, ${link.plane}${via}`);
  }
  return lines.join("\n");
}

export function parseClaudeOutput(stdout: string): { result: string; isError: boolean } {
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed.type !== "result") continue;
      return { result: typeof parsed.result === "string" ? parsed.result : "", isError: parsed.is_error === true || parsed.subtype !== "success" };
    } catch {
      continue;
    }
  }
  throw new Error(`claude returned no result: ${stdout.trim().slice(0, 400) || "(empty output)"}`);
}

export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("The answer had no JSON object.");
  return JSON.parse(body.slice(start, end + 1));
}

export interface GeneratorOptions {
  topology: Topology;
  claudePath: () => Promise<string>;
  model: () => Promise<string>;
  timeoutMs: number;
  run?: CommandRunner;
}

export function createGenerator(options: GeneratorOptions) {
  const run = options.run ?? spawnRunner;

  async function ask(message: string): Promise<string> {
    const args = ["-p", "--output-format", "json", "--model", await options.model(), "--tools", "", "--no-session-persistence", "--system-prompt", SYSTEM_PROMPT];
    const result = await run(await options.claudePath(), args, { stdin: message, timeoutMs: options.timeoutMs });
    if (result.code !== 0 && result.stdout.trim() === "") throw new Error(`claude exited with ${result.code ?? "a signal"}: ${result.stderr.trim().slice(0, 400) || "no output"}`);
    const parsed = parseClaudeOutput(result.stdout);
    if (parsed.isError) throw new Error(`claude could not answer: ${parsed.result.slice(0, 400)}`);
    return parsed.result;
  }

  async function attempt<T>(message: string, schema: z.ZodType<T>, check: (value: T) => string[]): Promise<T> {
    let request = message;
    let last = "";
    for (let round = 0; round < 2; round += 1) {
      const answer = await ask(request);
      const parsed = schema.safeParse((() => {
        try {
          return extractJson(answer);
        } catch (cause) {
          return { error: cause instanceof Error ? cause.message : String(cause) };
        }
      })());
      const problems = parsed.success ? check(parsed.data) : parsed.error.issues.slice(0, 12).map((issue) => `${issue.path.join(".")}: ${issue.message}`);
      if (parsed.success && problems.length === 0) return parsed.data;
      last = problems.join("; ");
      request = `${message}\n\nYour previous answer:\n${answer.slice(0, 20_000)}\n\nIt had these problems; fix every one and answer again with the whole JSON object:\n- ${problems.join("\n- ")}`;
    }
    throw new Error(`The generated flow still didn't match the network: ${last.slice(0, 600)}`);
  }

  const context = () => `${catalogText(options.topology)}\n\n${FORMAT}`;

  return {
    async create(prompt: string): Promise<Omit<NetFlow, "id">> {
      const message = `${context()}\n\nAnswer with { "title", "summary" (1-2 sentences), "access" (e.g. "5G", "4G", "4G + IMS"), "steps": [...] }.\n\nRequest:\n${prompt}`;
      const draft = await attempt(message, draftSchema, (value) => checkFlow(options.topology, { id: "draft", ...value }));
      return { ...draft, prompt, createdAt: new Date().toISOString() };
    },

    async fork(flow: NetFlow, prefix: FlowItem[], tail: FlowItem[], prompt: string) {
      const message = [
        context(),
        `Flow "${flow.title}" so far, up to and including the step to fork from:\n${JSON.stringify(prefix)}`,
        tail.length > 0 ? `What happens next as written:\n${JSON.stringify(tail).slice(0, 8000)}` : "The flow ends here as written.",
        `Write the alternative continuation the user asks for, from that point. Answer with { "question": the fork question, "existing": short label for what happens as written, "label": short label for the new branch, "steps": [...] }.`,
        `Request:\n${prompt}`,
      ].join("\n\n");
      return attempt(message, forkDraftSchema, (value) => checkFlow(options.topology, { id: "fork", title: "", summary: "", access: "", steps: value.steps }));
    },
  };
}

export type Generator = ReturnType<typeof createGenerator>;
