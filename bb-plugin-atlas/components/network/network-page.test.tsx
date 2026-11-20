// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

afterEach(cleanup);

const rpc = { network: () => ({ flows: [], jobs: [], model: "opus" }), specClause: () => ({ available: false, clause: null }) };

async function open(subPath: string) {
  const app = await loadPluginApp(() => import("../../app"));
  const panel = app.navPanels.find(({ path }) => path === "network")!;
  const slot = renderSlot(panel, { subPath }, { rpc });
  const node = (id: string) => slot.container.querySelector(`.net-node[data-id="${id}"]`);
  await waitFor(() => expect(slot.container.querySelector(".net-node")).not.toBeNull());
  return { slot, node };
}

describe("3GPP Network page", () => {
  it("is its own page next to the Atlas", async () => {
    const app = await loadPluginApp(() => import("../../app"));
    expect(app.navPanels.map(({ path, title }) => [path, title])).toEqual([
      ["atlas", "Atlas"],
      ["network", "3GPP Network"],
    ]);
  });

  it("expands one group without touching the others, and folds it back", async () => {
    const { slot, node } = await open("");
    expect(node("imscore")).not.toBeNull();
    expect(node("epc")).not.toBeNull();
    fireEvent.click(node("imscore")!);
    await waitFor(() => expect(node("pcscf")).not.toBeNull());
    expect(node("epc")).not.toBeNull();
    expect(node("imsas")).not.toBeNull();
    fireEvent.click(slot.getByRole("button", { name: "Collapse IMS Core" }));
    await waitFor(() => expect(node("imscore")).not.toBeNull());
  });

  it("opens a flow showing only the parts it uses, and steps with the arrow keys", async () => {
    const { slot, node } = await open("5g-sms-over-nas");
    await waitFor(() => expect(node("smsf")).not.toBeNull());
    expect(node("hss")).toBeNull();
    expect(node("epc")).toBeNull();
    expect(slot.container.querySelector(".net-lane-control")).not.toBeNull();
    expect(slot.getByText(/^1\/\d+$/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => expect(slot.getByText(/^3\/\d+$/)).toBeTruthy());
    await waitFor(() => expect(slot.container.querySelector(".net-svg.atlas-focus")).not.toBeNull(), { timeout: 2000 });
    expect(slot.container.querySelector(".net-node.atlas-on")).not.toBeNull();
    expect(slot.getByRole("heading", { name: "SMS over NAS: registration and delivery (5G)" })).toBeTruthy();
  });

  it("splits into a pane per branch at a fork and follows one", async () => {
    const { slot } = await open("5g-registration");
    const stages = () => slot.container.querySelectorAll("[data-testid=network-stage]").length;
    expect(stages()).toBe(1);
    for (let i = 0; i < 12; i += 1) fireEvent.keyDown(window, { key: "ArrowRight" });
    await waitFor(() => expect(stages()).toBe(2));
    fireEvent.click(slot.getAllByRole("button", { name: "Follow" })[1]!);
    await waitFor(() => expect(stages()).toBe(1));
    expect(slot.getByRole("button", { name: "All branches" })).toBeTruthy();
  });
});
