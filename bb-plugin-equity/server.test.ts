import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { describeExercise, describePosition, describeScenario } from "./agent";
import { buildPrompt, createAssistant, parseResult } from "./assistant";
import { applyChanges, ChangeError, type Change } from "./changes";
import { demoData, emptyData } from "./engine/model";
import { assistantJsonSchema, assistantReplySchema } from "./schema";
import { createStore, type Kv } from "./store";
import { open, seal, staticKey, VaultError } from "./vault";

const ON = "2026-12-06";
let counter = 0;
const newId = (prefix: string) => `${prefix}-${++counter}`;

function memoryKv(): Kv & { raw: Map<string, unknown> } {
  const raw = new Map<string, unknown>();
  return {
    raw,
    get: async <T>(key: string) => (raw.get(key) as T | undefined) ?? null,
    set: async (key, value) => void raw.set(key, structuredClone(value)),
    delete: async (key) => raw.delete(key),
  };
}

describe("vault and store", () => {
  it("round-trips data and never stores plaintext", async () => {
    const kv = memoryKv();
    const store = createStore(kv, staticKey(randomBytes(32)));
    await store.saveData(demoData());
    expect(JSON.stringify(kv.raw.get("data"))).not.toContain("Halcyon");
    expect((await store.data())?.company.name).toBe("Halcyon Robotics");
  });
  it("refuses to read data sealed with another key", async () => {
    const kv = memoryKv();
    await createStore(kv, staticKey(randomBytes(32))).saveData(demoData());
    await expect(createStore(kv, staticKey(randomBytes(32))).data()).rejects.toBeInstanceOf(VaultError);
  });
  it("detects tampering", () => {
    const key = randomBytes(32);
    const sealed = seal(key, { a: 1 });
    expect(() => open(key, { ...sealed, data: Buffer.from("x").toString("base64") })).toThrow(VaultError);
  });
  it("keeps only the most recent chat messages", async () => {
    const store = createStore(memoryKv(), staticKey(randomBytes(32)));
    const message = (index: number) => ({ id: `m${index}`, role: "user" as const, text: "hi", at: "", attachments: [], changes: [], status: "none" as const, error: null });
    await store.saveChat(Array.from({ length: 70 }, (_, index) => message(index)));
    const messages = await store.chat();
    expect(messages).toHaveLength(60);
    expect(messages[0]?.id).toBe("m10");
  });
});

describe("changes", () => {
  it("adds a grant with defaults and records an exercise", () => {
    const changes: Change[] = [
      { op: "upsert_grant", summary: "Add ISO", grant: { id: "ISO-27", type: "ISO", grantDate: "2027-01-10", shares: 8_000, strike: 4.1 } },
      { op: "add_lot", summary: "Exercise", grantId: "ISO-23", lot: { date: "2026-12-05", shares: 5_000, fmv: 4.1 } },
    ];
    const next = applyChanges(demoData(), changes, newId);
    const added = next.grants.find((grant) => grant.id === "ISO-27");
    expect(added).toMatchObject({ vestStart: "2027-01-10", vestMonths: 48, cliffMonths: 12, expiration: "2037-01-10", doubleTrigger: false });
    expect(next.grants.find((grant) => grant.id === "ISO-23")?.lots.map((lot) => lot.shares)).toEqual([10_000, 5_000]);
  });
  it("updates an existing grant in place", () => {
    const next = applyChanges(demoData(), [{ op: "upsert_grant", summary: "Fix strike", grant: { id: "NSO-25", strike: 3 } }], newId);
    expect(next.grants.find((grant) => grant.id === "NSO-25")).toMatchObject({ strike: 3, shares: 12_000 });
  });
  it("rejects incomplete new records", () => {
    expect(() => applyChanges(demoData(), [{ op: "upsert_grant", summary: "x", grant: { id: "NEW" } }], newId)).toThrow(ChangeError);
    expect(() => applyChanges(demoData(), [{ op: "add_lot", summary: "x", grantId: "NOPE", lot: { date: ON, shares: 1, fmv: 1 } }], newId)).toThrow(ChangeError);
  });
  it("keeps 409A history and quotes sorted", () => {
    const next = applyChanges(demoData(), [
      { op: "add_fmv", summary: "409A", date: "2026-01-01", price: 3.8 },
      { op: "add_mark", summary: "quote", mark: { date: "2026-12-01", price: 12, source: "Forge", kind: "bid" } },
    ], newId);
    expect(next.company.fmv.map((point) => point.date)).toEqual([...next.company.fmv.map((point) => point.date)].sort());
    expect(next.marks.at(-1)?.price).toBe(12);
  });
  it("starts fresh", () => {
    expect(applyChanges(demoData(), [{ op: "start_fresh", summary: "Clear" }], newId)).toEqual(emptyData());
  });
});

describe("assistant", () => {
  it("emits a JSON schema without oneOf", () => {
    const schema = assistantJsonSchema();
    expect(schema).not.toContain('"oneOf"');
    expect(JSON.parse(schema).properties.changes.type).toBe("array");
  });
  it("parses structured output and rejects invalid changes", () => {
    const ok = JSON.stringify({ type: "result", subtype: "success", is_error: false, structured_output: { reply: "Done", changes: [{ op: "remove_mark", summary: "Drop", id: "m1" }] } });
    expect(parseResult(ok, assistantReplySchema).changes).toHaveLength(1);
    const bad = JSON.stringify({ type: "result", subtype: "success", is_error: false, structured_output: { reply: "x", changes: [{ op: "explode" }] } });
    expect(() => parseResult(bad, assistantReplySchema)).toThrow(/can't use/);
  });
  it("puts the data, history and attachments in the prompt", () => {
    const prompt = buildPrompt({
      data: demoData(),
      on: ON,
      context: "Taxes",
      history: [{ id: "a", role: "user", text: "earlier question", at: "", attachments: [], changes: [], status: "none", error: null }],
      message: "what is AMT?",
      files: ["/tmp/grant.pdf"],
    });
    expect(prompt).toContain("Today is 2026-12-06.");
    expect(prompt).toContain("Taxes tab");
    expect(prompt).toContain("sample demo data");
    expect(prompt).toContain('"amtFreeExerciseThisYear":{"isoShares":');
    expect(prompt).toContain("User: earlier question");
    expect(prompt).toContain("/tmp/grant.pdf");
    expect(prompt.endsWith("User: what is AMT?")).toBe(true);
  });
  it("runs claude with the schema and read-only tools", async () => {
    let seen: readonly string[] = [];
    const assistant = createAssistant({
      claudePath: async () => "claude",
      model: async () => "sonnet",
      timeoutMs: 1000,
      run: async (_command, args) => {
        seen = args;
        return { code: 0, stderr: "", stdout: JSON.stringify({ type: "result", subtype: "success", structured_output: { reply: "Hi", changes: [] } }) };
      },
    });
    const answer = await assistant.ask({ data: null, on: ON, context: "", history: [], message: "hi", attachments: [{ name: "a.pdf", base64: "aGk=" }] });
    expect(answer.reply).toBe("Hi");
    expect(seen).toContain("--json-schema");
    expect(seen[seen.indexOf("--tools") + 1]).toBe("WebSearch,WebFetch,Read");
  });
});

describe("agent tools", () => {
  const data = demoData();
  it("describes the position", () => {
    const text = describePosition(data, ON);
    expect(text).toContain("demo data");
    expect(text).toContain("at preferred $778,625");
    expect(text).toContain("ISO-23\tISO");
  });
  it("describes a scenario from a valuation or a share price", () => {
    expect(describeScenario(data, ON, { exitValuation: 1.5e9, exitDate: "2028-06-30", dilution: 0 })).toContain("common $25.86 per share");
    expect(describeScenario(data, ON, { sharePrice: 20, exitDate: "2028-06-30", dilution: 0 })).toContain("(best net)");
    expect(describeScenario(data, ON, { exitValuation: 1.5e9, exitDate: "2028-06-30", dilution: 0 })).toContain("Shares counted: vested by exit, assuming the user stays");
    expect(describeScenario(data, ON, { exitValuation: 1.5e9, exitDate: "2028-06-30", dilution: 0, scope: "all" })).toContain("RSUs settling at the exit: 6,000 shares");
    expect(describePosition(data, ON)).toContain("Unvested at preferred: $197,675, fully vested 2030-01-15");
  });
  it("describes exercise tax and AMT headroom", () => {
    const text = describeExercise(data, ON, {});
    expect(text).toMatch(/AMT-free ISO headroom this year: 9,4\d\d of 27,500/);
    expect(text).toContain("Uses 2026 tax tables.");
  });
});
