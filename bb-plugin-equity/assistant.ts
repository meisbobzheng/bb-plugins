import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { latestFmv, latestMark, type EquityData } from "./engine/model";
import { allocateIsos, amtFreeIsos, exerciseCost } from "./engine/scenarios";
import { alerts } from "./engine/timeline";
import { vestedValue } from "./engine/vesting";
import type { z } from "zod";
import type { Attachment } from "./contract";
import type { Extraction } from "./extraction";
import { assistantJsonSchema, assistantReplySchema, extractionSchema, toJsonSchema } from "./schema";
import type { ChatMessage } from "./store";
import { xlsxToCsv } from "./xlsx";

const HISTORY_TURNS = 12;
const TOOLS = ["WebSearch", "WebFetch", "Read"];

export const SYSTEM_PROMPT = [
  "You are the assistant inside Equity, a bb plugin where the user tracks and plans their startup equity: stock options (ISO, NSO), RSUs, RSAs, early exercise and 83(b), 409A and preferred prices, secondary quotes, and exit scenarios.",
  "You do two things: explain (terms, taxes, holding periods, strategies, what their numbers mean) and edit their data by returning changes.",
  "Answer in concise Markdown with concrete numbers from their data. Taxes in the plugin use 2026 federal tables (regular, AMT, NIIT, Medicare, Social Security) and California or no state tax. Say so when a question needs another state, QSBS, or an advisor.",
  "Return changes only when the user asks to add, update or remove something, or attaches a document to import. Use the ids already in their data. Never invent a number: if a required value is unknown, ask instead of guessing. Use YYYY-MM-DD dates and plain dollar numbers.",
  "For an exercise, add_lot records the shares, the exercise date, and the FMV on that date (the latest 409A unless the user says otherwise). For a grant document, read the attached file and propose upsert_grant changes with type, dates, shares, strike, vesting schedule and expiration.",
  "When asked to find secondary prices, search the web for recent secondary trades, bids, asks, tender offers or Caplight/Forge/Hiive/EquityZen estimates for the user's company. Propose add_mark changes only for quotes you actually found, with the source URL in note, and say how confident you are.",
  "Every change needs a one-line summary. The user reviews and applies changes, so describe them plainly in your reply as well.",
  "These are estimates, not tax or investment advice; say so briefly when giving tax or sell advice.",
  "When the context says the user is in setup, you are their setup guide: review the step they name, point out what is missing or inconsistent using the checks the plugin lists, explain where to find each missing value (which Carta page, which line of a grant agreement or Form 3921), ask at most three short follow-up questions, and propose changes for anything they tell you. When they ask you to look up public information, search the web for the company's latest priced round (series, price per share, date, post-money valuation) and recent tender or secondary prices, and propose set_company, add_fmv or add_mark changes only with cited sources. Mark values you estimated with mark_estimates using keys like company.commonShares.",
].join(" ");

export const EXTRACT_PROMPT = [
  "You extract startup equity data from the user's documents: Carta portfolio, grant detail and vesting schedule screenshots, Carta exports, option grant notices and agreements, Form 3921s and 83(b) letters.",
  "Read every attached file with the Read tool. Report exactly what the documents say. Use null when a value is not shown; never guess. Give each value a confidence (high when printed clearly, medium when derived, for example a vesting start computed from a schedule, low when the image is unclear) and a source with the file name and the exact text.",
  "Return one grant per grant in the documents. When a grant matches one the user already has (same type, grant date and share count), reuse its id. Otherwise use ids like ISO-23: the type and the two-digit grant year, adding -2 for a second grant that year.",
  "Exercises and early exercises go in lots, with the fair market value on the exercise date (Form 3921 box 4). A 409A price shown on a page goes in fmv with its date. Use YYYY-MM-DD dates and plain numbers.",
].join(" ");

export interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (command: string, args: readonly string[], options: { stdin: string; cwd: string; timeoutMs: number }) => Promise<CommandResult>;

export const spawnRunner: CommandRunner = (command, args, { stdin, cwd, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`claude did not answer within ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(stdin);
  });

export function parseResult<T>(stdout: string, schema: z.ZodType<T>): T {
  for (const line of stdout.split("\n").reverse()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (parsed.type !== "result") continue;
    if (parsed.is_error === true || parsed.subtype !== "success") throw new Error(`claude could not answer: ${String(parsed.result ?? parsed.subtype).slice(0, 500)}`);
    const result = schema.safeParse(parsed.structured_output);
    if (!result.success) throw new Error(`claude returned something this plugin can't use: ${result.error.issues[0]?.message ?? "invalid output"}`);
    return result.data;
  }
  throw new Error(`claude returned no result: ${stdout.trim().slice(0, 500) || "(empty output)"}`);
}

async function materialize(dir: string, attachments: readonly Attachment[]): Promise<string[]> {
  const files: string[] = [];
  for (const [index, attachment] of attachments.entries()) {
    const name = path.basename(attachment.name).replace(/[^\w.-]+/g, "_");
    const bytes = Buffer.from(attachment.base64, "base64");
    const spreadsheet = /\.xlsx$/i.test(name);
    const folder = path.join(dir, String(index + 1));
    await mkdir(folder);
    const file = path.join(folder, spreadsheet ? `${name}.csv` : name);
    await writeFile(file, spreadsheet ? xlsxToCsv(bytes) : bytes);
    files.push(file);
  }
  return files;
}

function snapshot(data: EquityData | null, on: string): string {
  if (data === null) return "The user has not entered any equity data yet.";
  const fmv = latestFmv(data.company);
  const mark = latestMark(data.marks);
  const free = amtFreeIsos(data, on);
  const computed = {
    vestedValue: {
      preferred: Math.round(vestedValue(data, data.company.preferred.price, on)),
      fmv409a: fmv === null ? null : Math.round(vestedValue(data, fmv.price, on)),
      secondary: mark === null ? null : Math.round(vestedValue(data, mark.price, on)),
    },
    amtFreeExerciseThisYear: { isoShares: free, spreadDollars: Math.round(exerciseCost(data, on, allocateIsos(data, on, free)).bargain) },
    alerts: alerts(data, on).map((alert) => `${alert.date}: ${alert.title} (${alert.detail})`),
  };
  return [`Their data${data.demo ? " (sample demo data, not real)" : ""}:`, "```json", JSON.stringify(data), "```", "Computed by the plugin:", "```json", JSON.stringify(computed), "```"].join("\n");
}

export function buildPrompt(input: { data: EquityData | null; on: string; context: string; history: readonly ChatMessage[]; message: string; files: readonly string[] }): string {
  const turns = input.history.slice(-HISTORY_TURNS).map((turn) => `${turn.role === "user" ? "User" : "You"}: ${turn.text}`);
  return [
    `Today is ${input.on}.`,
    input.context === "" ? "" : `The user is looking at the ${input.context} tab.`,
    snapshot(input.data, input.on),
    turns.length === 0 ? "" : ["Recent conversation:", ...turns].join("\n"),
    input.files.length === 0 ? "" : ["Attached files (read them with the Read tool):", ...input.files.map((file) => `- ${file}`)].join("\n"),
    `User: ${input.message}`,
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

export interface AssistantOptions {
  claudePath: () => Promise<string>;
  model: () => Promise<string>;
  timeoutMs: number;
  run?: CommandRunner;
}

export function createAssistant(options: AssistantOptions) {
  const run = options.run ?? spawnRunner;
  async function invoke<T>(request: { system: string; schema: z.ZodType<T>; jsonSchema: string; tools: readonly string[]; attachments: readonly Attachment[]; prompt: (files: string[]) => string }): Promise<T> {
    const dir = await mkdtemp(path.join(tmpdir(), "bb-equity-"));
    try {
      const files = await materialize(dir, request.attachments);
      const args = ["-p", "--output-format", "json", "--model", await options.model(), "--no-session-persistence", "--system-prompt", request.system, "--json-schema", request.jsonSchema, "--tools", request.tools.join(","), "--allowedTools", ...request.tools, "--add-dir", dir];
      const result = await run(await options.claudePath(), args, { stdin: request.prompt(files), cwd: dir, timeoutMs: options.timeoutMs });
      if (result.code !== 0 && result.stdout.trim() === "") throw new Error(`claude exited with ${result.code ?? "a signal"}: ${result.stderr.trim().slice(0, 500) || "no output"}`);
      return parseResult(result.stdout, request.schema);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return {
    ask(input: { data: EquityData | null; on: string; context: string; history: readonly ChatMessage[]; message: string; attachments: readonly Attachment[] }) {
      return invoke({ system: SYSTEM_PROMPT, schema: assistantReplySchema, jsonSchema: assistantJsonSchema(), tools: TOOLS, attachments: input.attachments, prompt: (files) => buildPrompt({ ...input, files }) });
    },
    extract(input: { data: EquityData | null; on: string; attachments: readonly Attachment[] }): Promise<Extraction> {
      return invoke({
        system: EXTRACT_PROMPT,
        schema: extractionSchema,
        jsonSchema: toJsonSchema(extractionSchema),
        tools: ["Read"],
        attachments: input.attachments,
        prompt: (files) =>
          [
            `Today is ${input.on}.`,
            input.data === null || input.data.grants.length === 0 ? "The user has no grants yet." : `The user's existing grants: ${JSON.stringify(input.data.grants.map(({ id, type, grantDate, shares, strike }) => ({ id, type, grantDate, shares, strike })))}`,
            ["Files:", ...files.map((file) => `- ${file}`)].join("\n"),
          ].join("\n\n"),
      });
    },
  };
}

export type Assistant = ReturnType<typeof createAssistant>;
