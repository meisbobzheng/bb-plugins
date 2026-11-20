import { describe, expect, it } from "vitest";
import { createNetworkService, type Kv } from "./service";

function memoryKv(): Kv {
  const rows = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => rows.get(key) as T | undefined,
    set: async (key, value) => void rows.set(key, value),
    delete: async (key) => void rows.delete(key),
    list: async (prefix = "") => [...rows.keys()].filter((key) => key.startsWith(prefix)),
  };
}

const reply = (value: unknown) => ({ code: 0, stdout: JSON.stringify({ type: "result", subtype: "success", result: "```json\n" + JSON.stringify(value) + "\n```" }), stderr: "" });

const draft = {
  title: "SMS over NAS happy path",
  summary: "Registers for SMS and delivers one.",
  access: "5G",
  steps: [
    { from: "ue", to: "amf", message: "Registration Request", note: "Asks for SMS over NAS." },
    { from: "amf", to: "smsf", message: "Nsmsf_SMService_Activate Request", interface: "N20" },
  ],
};

function service(answers: unknown[], calls: Array<{ pluginId: string; method: string; input: unknown }> = []) {
  const prompts: string[] = [];
  let published = 0;
  const svc = createNetworkService({
    kv: memoryKv(),
    callRpc: async (args) => {
      calls.push({ pluginId: args.pluginId, method: args.method, input: args.input });
      return args.outputSchema.parse(args.method === "save" ? { id: "lib_12345678", title: "x" } : { clause: null });
    },
    publish: () => void (published += 1),
    claudePath: async () => "claude",
    model: async () => "opus",
    run: async (_command, _args, { stdin }) => (prompts.push(stdin), reply(answers.shift())),
    now: () => new Date("2026-11-20T00:00:00.000Z"),
  });
  const settle = async () => {
    for (let i = 0; i < 50 && (await svc.state()).jobs.some((job) => job.status === "running"); i += 1) await new Promise((done) => setTimeout(done, 5));
    return svc.state();
  };
  return { svc, prompts, settle, published: () => published };
}

describe("network service", () => {
  it("generates a flow in the background and saves it", async () => {
    const { svc, prompts, settle } = service([draft]);
    const job = svc.generate("show me SMS over NAS");
    expect(job.status).toBe("running");
    const state = await settle();
    expect(state.jobs[0]).toMatchObject({ status: "done", flowId: state.flows[0]!.id });
    expect(state.flows[0]).toMatchObject({ title: "SMS over NAS happy path", prompt: "show me SMS over NAS" });
    expect(prompts[0]).toContain("smsf: SMSF (SMS Function)");
    expect(prompts[0]).toContain("Request:\nshow me SMS over NAS");
  });

  it("sends problems back once, then fails with them", async () => {
    const bad = { ...draft, steps: [{ from: "ue", to: "hss", message: "Hello" }] };
    const { svc, prompts, settle } = service([bad, bad]);
    svc.generate("anything");
    const state = await settle();
    expect(prompts[1]).toContain("- steps[0]: No interface between ue and hss");
    expect(state.jobs[0]).toMatchObject({ status: "failed" });
    expect(state.jobs[0]!.error).toContain("No interface between ue and hss");
    expect(state.flows).toEqual([]);
  });

  it("forks a saved flow at a step into two branches", async () => {
    const fork = { question: "Is the SMSF reachable?", existing: "Reachable", label: "SMSF down", steps: [{ from: "amf", to: "ue", message: "Registration Accept", note: "Without SMS allowed." }] };
    const { svc, prompts, settle } = service([draft, fork]);
    svc.generate("x");
    const id = (await settle()).flows[0]!.id;
    svc.fork(id, "0", "what if the SMSF is down?");
    const state = await settle();
    expect(prompts[1]).toContain("What happens next as written");
    expect(state.flows[0]!.steps[1]).toMatchObject({ fork: "Is the SMSF reachable?", branches: [{ label: "Reachable" }, { label: "SMSF down" }] });
  });

  it("saves a flow to the Library as a mermaid sequence diagram", async () => {
    const calls: Array<{ pluginId: string; method: string; input: unknown }> = [];
    const { svc, settle } = service([draft], calls);
    svc.generate("x");
    const id = (await settle()).flows[0]!.id;
    await svc.saveToLibrary(id);
    const input = calls.find(({ method }) => method === "save")!.input as { body: string; kind: string };
    expect(input.kind).toBe("flow");
    expect(input.body).toContain("```mermaid\nsequenceDiagram\n  participant ue as UE");
    expect(input.body).toContain("amf->>smsf: N20 · Nsmsf_SMService_Activate Request");
  });

  it("reports Spec Search as unavailable when it isn't running", async () => {
    const svc = createNetworkService({ kv: memoryKv(), callRpc: async () => Promise.reject(new Error("not running")), publish: () => {}, claudePath: async () => "claude", model: async () => "opus" });
    expect(await svc.clause("23.502", "4.2.2.2.2")).toEqual({ available: false, clause: null });
  });
});
