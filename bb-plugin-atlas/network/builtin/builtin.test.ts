import { describe, expect, it } from "vitest";
import { NETWORK } from "../catalog";
import { checkFlow } from "../flows";
import { topologyOf } from "../graph";
import { BUILTIN_FLOWS } from "./index";

const topology = topologyOf(NETWORK);

describe("built-in flows", () => {
  it("have unique ids", () => {
    expect(new Set(BUILTIN_FLOWS.map(({ id }) => id)).size).toBe(BUILTIN_FLOWS.length);
  });

  it.each(BUILTIN_FLOWS.map((flow) => [flow.id, flow] as const))("%s matches the network", (_id, flow) => {
    expect(checkFlow(topology, flow)).toEqual([]);
  });
});
