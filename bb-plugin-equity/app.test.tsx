// @vitest-environment jsdom
import { act, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { demoData, emptyData, type EquityData } from "./engine/model";
import type { Extraction } from "./extraction";
import type { ChatMessage } from "./store";

const load = () => loadPluginApp(() => import("./app"));

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

const pending: ChatMessage = {
  id: "msg-1",
  role: "assistant",
  text: "I'll record the exercise.",
  at: "2026-12-06T00:00:00.000Z",
  attachments: [],
  changes: [{ op: "add_lot", summary: "Record 2,000 ISO-23 shares exercised today", grantId: "ISO-23", lot: { date: "2026-12-06", shares: 2000, fmv: 4.1 } }],
  status: "pending",
  error: null,
};

const missing = { value: null, confidence: "low" as const, source: "" };
const found = <T,>(value: T) => ({ value, confidence: "high" as const, source: "carta.png" });

const EXTRACTION: Extraction = {
  company: { name: found("Acme"), round: found("Series A"), preferredPrice: found(3), roundDate: found("2026-01-10"), postMoneyValuation: missing, fullyDilutedShares: found(20_000_000) },
  fmv: [],
  grants: [{ id: found("ISO-26"), type: found("ISO" as const), grantDate: found("2026-02-01"), shares: found(10_000), strike: found(0.9), vestStart: missing, vestMonths: missing, cliffMonths: missing, vestEvery: missing, expiration: missing, exerciseWindowDays: missing, doubleTrigger: missing }],
  lots: [],
  notes: "",
};

function rpc(overrides: Record<string, (input: unknown) => unknown> = {}) {
  return {
    data_get: () => ({ data: demoData(), error: null }),
    chat_list: () => ({ messages: [], error: null }),
    status: () => ({ claude: { available: true, path: "claude", model: "sonnet" } }),
    ...overrides,
  };
}

describe("Equity page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("registers one nav panel", async () => {
    const app = await load();
    expect(app.navPanels.map((panel) => panel.id)).toEqual(["equity"]);
  });

  it("starts a new user in setup", async () => {
    const app = await load();
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, { rpc: rpc({ data_get: () => ({ data: null, error: null }) }) });
    await settle();
    expect(await slot.findByText("Let's get your equity in")).toBeTruthy();
    expect(slot.getByText("What to gather")).toBeTruthy();
  });

  it("imports documents through the review table", async () => {
    const app = await load();
    const saved: EquityData[] = [];
    let stored: EquityData = emptyData();
    const applied: unknown[] = [];
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, {
      rpc: rpc({
        data_get: () => ({ data: stored, error: null }),
        data_save: (input) => {
          stored = (input as { data: EquityData }).data;
          saved.push(stored);
          return { data: stored };
        },
        data_apply: (input) => {
          applied.push(input);
          return { data: stored };
        },
        import_extract: () => ({ extraction: EXTRACTION }),
      }),
    });
    await settle();
    const picker = slot.container.querySelector('input[type="file"][accept*="xlsx"]') as HTMLInputElement;
    fireEvent.change(picker, { target: { files: [new File(["x"], "carta.png", { type: "image/png" })] } });
    await settle();
    await settle();
    expect(await slot.findByText(/We found 1 grant and your company details in 1 file/)).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: /^Accept/ }));
    await settle();
    const changes = (applied[0] as { changes: { op: string }[] }).changes.map((change) => change.op);
    expect(changes).toEqual(["set_company", "upsert_grant", "mark_estimates"]);
    expect(saved.at(-1)?.setup.step).toBe("review");
  });

  it("lets a demo user switch to their own data", async () => {
    const app = await load();
    const reset: unknown[] = [];
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, { rpc: rpc({ data_reset: (input) => (reset.push(input), { data: emptyData() }) }) });
    await settle();
    fireEvent.click(await slot.findByRole("button", { name: "Demo data · set up mine" }));
    await settle();
    expect(reset).toEqual([{ to: "empty" }]);
    expect(await slot.findByText("Let's get your equity in")).toBeTruthy();
  });

  it("explains locked data instead of overwriting it", async () => {
    const app = await load();
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, { rpc: rpc({ data_get: () => ({ data: null, error: "could not be decrypted" }) }) });
    await settle();
    expect(await slot.findByText("Equity data is locked")).toBeTruthy();
  });

  it("renders every tab with demo data", async () => {
    const app = await load();
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, { rpc: rpc() });
    await settle();
    expect((await slot.findAllByText("$778,625")).length).toBeGreaterThan(0);
    expect(slot.getByText("+$197,675 unvested")).toBeTruthy();
    expect(slot.getByText("Vesting schedule")).toBeTruthy();
    const expectations: [string, string][] = [
      ["Grants", "Your grants"],
      ["Scenarios", "vested-by-exit shares"],
      ["Taxes", "When you sell"],
      ["Timeline", "If you left today"],
      ["Secondary", "Quotes"],
      ["Learn", "Learn the vocabulary"],
      ["Overview", "Coming up"],
    ];
    for (const [tab, text] of expectations) {
      fireEvent.click(slot.getByRole("button", { name: new RegExp(`^${tab}`) }));
      await settle();
      expect(slot.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
    }
  });

  it("switches the value basis", async () => {
    const app = await load();
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, { rpc: rpc() });
    await settle();
    fireEvent.click(slot.getByRole("radio", { name: /409A/ }));
    expect((await slot.findAllByText("$197,875")).length).toBeGreaterThan(0);
  });

  it("applies the assistant's proposed changes", async () => {
    const app = await load();
    const applied: unknown[] = [];
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, {
      rpc: rpc({
        chat_list: () => ({ messages: [pending], error: null }),
        data_apply: (input) => {
          applied.push(input);
          return { data: demoData() };
        },
      }),
    });
    await settle();
    fireEvent.click(slot.getByRole("button", { name: "Ask the assistant" }));
    await settle();
    expect(await slot.findByText("Record 2,000 ISO-23 shares exercised today")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: "Apply change" }));
    await settle();
    expect(applied).toEqual([{ changes: pending.changes, messageId: "msg-1" }]);
  });
});
