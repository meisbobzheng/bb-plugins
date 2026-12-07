// @vitest-environment jsdom
import { act, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { demoData } from "./engine/model";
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

  it("welcomes a new user", async () => {
    const app = await load();
    const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, { rpc: rpc({ data_get: () => ({ data: null, error: null }) }) });
    await settle();
    expect(await slot.findByText("Make sense of your startup equity")).toBeTruthy();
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
    expect(await slot.findByText("$778,625")).toBeTruthy();
    const expectations: [string, string][] = [
      ["Grants", "Your grants"],
      ["Scenarios", "Strategy comparison"],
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
    expect(await slot.findByText("$197,875")).toBeTruthy();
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
