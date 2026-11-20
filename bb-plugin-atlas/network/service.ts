import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { ClauseLookup, NetworkState } from "../contract.js";
import { BUILTIN_FLOWS } from "./builtin/index.js";
import { NETWORK } from "./catalog.js";
import { forkAt, locate, prefixTo } from "./edit.js";
import { mermaidOf, pathsOf } from "./flows.js";
import { createGenerator, type CommandRunner } from "./generate.js";
import { topologyOf } from "./graph.js";
import { flowSchema, type FlowJob } from "./schema.js";
import type { NetFlow } from "./types.js";

const FLOW_PREFIX = "network-flow:";
const MAX_JOBS = 20;
const SPEC_PLUGIN = "spec-search";
const LIBRARY_PLUGIN = "library";

export interface Kv {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix?: string): Promise<string[]>;
}

export type CallRpc = <T>(args: { pluginId: string; method: string; input: unknown; outputSchema: z.ZodType<T> }) => Promise<T>;

export interface NetworkServiceOptions {
  kv: Kv;
  callRpc: CallRpc;
  publish: () => void;
  claudePath: () => Promise<string>;
  model: () => Promise<string>;
  timeoutMs?: number;
  run?: CommandRunner;
  now?: () => Date;
}

const clauseOutput = z.object({ clause: z.object({ clause: z.string(), title: z.string(), body: z.string(), spec: z.object({ spec: z.string(), kind: z.string() }) }).nullable() });
const savedOutput = z.object({ id: z.string(), title: z.string() });

export const slugOf = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "flow";

export function createNetworkService(options: NetworkServiceOptions) {
  const topology = topologyOf(NETWORK);
  const now = options.now ?? (() => new Date());
  const generator = createGenerator({ topology, claudePath: options.claudePath, model: options.model, timeoutMs: options.timeoutMs ?? 300_000, run: options.run });
  const jobs: FlowJob[] = [];

  async function saved(): Promise<NetFlow[]> {
    const keys = await options.kv.list(FLOW_PREFIX);
    const flows = await Promise.all(keys.map((key) => options.kv.get<unknown>(key)));
    return flows
      .flatMap((value) => {
        const parsed = flowSchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      })
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  }

  async function find(id: string): Promise<NetFlow> {
    const flow = BUILTIN_FLOWS.find((candidate) => candidate.id === id) ?? (await options.kv.get<NetFlow>(`${FLOW_PREFIX}${id}`));
    if (flow === undefined) throw new Error(`No flow "${id}".`);
    return flow;
  }

  async function store(flow: NetFlow): Promise<NetFlow> {
    const checked = flowSchema.parse(flow);
    await options.kv.set(`${FLOW_PREFIX}${checked.id}`, checked);
    return checked;
  }

  function start(kind: FlowJob["kind"], prompt: string, work: () => Promise<NetFlow>): FlowJob {
    const job: FlowJob = { id: `job-${randomBytes(4).toString("hex")}`, prompt, kind, status: "running", error: null, flowId: null, startedAt: now().toISOString() };
    jobs.unshift(job);
    jobs.splice(MAX_JOBS);
    options.publish();
    void work().then(
      (flow) => Object.assign(job, { status: "done", flowId: flow.id }),
      (cause: unknown) => Object.assign(job, { status: "failed", error: cause instanceof Error ? cause.message : String(cause) }),
    ).finally(options.publish);
    return { ...job };
  }

  return {
    topology,

    async state(): Promise<NetworkState> {
      return { flows: await saved(), jobs: jobs.map((job) => ({ ...job })), model: await options.model() };
    },

    generate(prompt: string): FlowJob {
      return start("new", prompt, async () => {
        const draft = await generator.create(prompt);
        return store({ ...draft, id: `${slugOf(draft.title)}-${randomBytes(2).toString("hex")}` });
      });
    },

    fork(flowId: string, at: string, prompt: string): FlowJob {
      return start("fork", prompt, async () => {
        const flow = await find(flowId);
        const found = locate(structuredClone(flow.steps), at);
        if (found === null) throw new Error(`No step ${at} in ${flow.title}.`);
        const draft = await generator.fork(flow, prefixTo(flow, at), found.list.slice(found.index + 1), prompt);
        const forked = forkAt(flow, at, draft);
        const builtin = BUILTIN_FLOWS.some(({ id }) => id === flowId);
        return store(builtin ? { ...forked, id: `${flow.id}-${randomBytes(2).toString("hex")}`, title: `${flow.title} + ${draft.label}`, prompt, createdAt: now().toISOString() } : forked);
      });
    },

    async remove(id: string): Promise<boolean> {
      const key = `${FLOW_PREFIX}${id}`;
      if ((await options.kv.get(key)) === undefined) return false;
      await options.kv.delete(key);
      options.publish();
      return true;
    },

    dismiss(id: string): boolean {
      const index = jobs.findIndex((job) => job.id === id && job.status !== "running");
      if (index < 0) return false;
      jobs.splice(index, 1);
      options.publish();
      return true;
    },

    async clause(spec: string, clause: string): Promise<ClauseLookup> {
      try {
        const { clause: found } = await options.callRpc({ pluginId: SPEC_PLUGIN, method: "clause", input: { spec, clause }, outputSchema: clauseOutput });
        return { available: true, clause: found === null ? null : { spec: `${found.spec.kind} ${found.spec.spec}`, clause: found.clause, title: found.title, body: found.body.slice(0, 4000) } };
      } catch {
        return { available: false, clause: null };
      }
    },

    async saveToLibrary(flowId: string) {
      const flow = await find(flowId);
      const branches = pathsOf(flow).length;
      const body = [
        flow.summary,
        "",
        `Access: ${flow.access}${branches > 1 ? ` · ${branches} branches` : ""}`,
        "",
        "```mermaid",
        mermaidOf(topology, flow),
        "```",
      ].join("\n");
      return options.callRpc({
        pluginId: LIBRARY_PLUGIN,
        method: "save",
        input: { title: flow.title, kind: "flow", summary: flow.summary.slice(0, 500), body, tags: [{ tag: "Call flow", group: "topics" }], threadId: null, messageId: null },
        outputSchema: savedOutput,
      });
    },
  };
}

export type NetworkService = ReturnType<typeof createNetworkService>;
