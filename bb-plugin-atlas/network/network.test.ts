import { describe, expect, it } from "vitest";
import { NETWORK } from "./catalog";
import { checkFlow, mermaidOf, panesAt, pathsOf, stateAt } from "./flows";
import { expansionFor, groupsToDepth, routeOf, topologyOf, viewOf } from "./graph";
import { layoutOf } from "./layout";
import { specRefs } from "./specs";
import type { NetFlow } from "./types";

const topology = topologyOf(NETWORK);

const sample: NetFlow = {
  id: "sample",
  title: "Sample",
  summary: "",
  access: "5G",
  steps: [
    { from: "ue", to: "amf", message: "Registration Request", state: { RM: "RM-DEREGISTERED" }, timers: { start: ["T3510"] } },
    {
      fork: "Does authentication pass?",
      branches: [
        { label: "Passes", steps: [{ from: "amf", to: "ausf", message: "Authenticate" }, { from: "amf", to: "ue", message: "Registration Accept", state: { RM: "RM-REGISTERED" }, timers: { stop: ["T3510"] } }] },
        { label: "Fails", steps: [{ from: "amf", to: "ue", message: "Registration Reject" }] },
      ],
    },
  ],
};

describe("the network catalog", () => {
  it("places every node exactly once and every link between known leaves", () => {
    const placed = [...topology.parent.keys()];
    expect(new Set(placed).size).toBe(placed.length);
    expect(placed.sort()).toEqual(NETWORK.nodes.map(({ id }) => id).sort());
    for (const link of NETWORK.links) {
      expect(topology.nodes.get(link.a)?.kind, link.id).not.toBe("group");
      expect(topology.nodes.get(link.b)?.kind, link.id).not.toBe("group");
    }
    expect(new Set(NETWORK.links.map(({ id }) => id)).size).toBe(NETWORK.links.length);
  });

  it("folds links into collapsed groups and expands one group alone", () => {
    const top = viewOf(topology, new Set());
    expect(top.nodes).toEqual(["ue", "ran", "core", "bss", "ims", "dn", "messaging", "interconnect"]);
    expect(top.links.find(({ id }) => id === "core|ran")?.label).toBe("S1-MME · S1-U · N2 +1");
    const ims = viewOf(topology, new Set(["ims"]));
    expect(ims.nodes).toEqual(["ue", "ran", "core", "bss", "imscore", "imsas", "imsmedia", "dn", "messaging", "interconnect"]);
    expect(viewOf(topology, groupsToDepth(topology, 9)).nodes).toEqual(topology.order);
  });

  it("routes logical interfaces over their transport", () => {
    expect(routeOf(topology, "ue", "amf", undefined).hops.map(({ to }) => to)).toEqual(["gnb", "amf"]);
    expect(routeOf(topology, "ue", "pcscf", ["gnb", "upf"]).hops.map(({ link }) => link?.label)).toEqual(["NR-Uu", "N3", "N6"]);
    expect(routeOf(topology, "pcscf", "ue", undefined).hops.map(({ to }) => to)).toEqual(["pgwu", "sgwu", "enb", "ue"]);
    expect(routeOf(topology, "amf", "udm", undefined).problem).toBeNull();
    expect(routeOf(topology, "amf", "hss", undefined).problem).toBe("No interface between amf and hss");
  });
});

describe("flows", () => {
  it("splits into lockstep panes at a fork", () => {
    const paths = pathsOf(sample);
    expect(paths.map(({ id, labels }) => [id, labels])).toEqual([["0", ["Passes"]], ["1", ["Fails"]]]);
    expect(panesAt(paths, 0)).toHaveLength(1);
    expect(panesAt(paths, 2).map(({ index, ended }) => [index, ended])).toEqual([[2, false], [1, true]]);
    expect(stateAt(paths[0]!, 2)).toEqual({ values: [{ key: "RM", value: "RM-REGISTERED", changed: true }], timers: [] });
    expect(stateAt(paths[1]!, 2).timers).toEqual([{ name: "T3510", changed: false }]);
    expect(checkFlow(topology, sample)).toEqual([]);
    expect(expansionFor(topology, ["amf"])).toEqual(new Set(["core", "fivegc"]));
  });

  it("reports unknown nodes, groups, and missing interfaces", () => {
    const bad: NetFlow = { ...sample, steps: [{ from: "ue", to: "ims", message: "x" }, { from: "amf", to: "hss", message: "y" }, { from: "foo", to: "amf", message: "z" }] };
    expect(checkFlow(topology, bad)).toEqual([
      'steps[0]: "ims" is a group; use one of imscore, imsas, imsmedia',
      "steps[1]: No interface between amf and hss",
      'steps[2]: no node "foo"',
    ]);
  });

  it("writes mermaid with alt blocks for forks", () => {
    expect(mermaidOf(topology, sample)).toBe(
      [
        "sequenceDiagram",
        "  participant ue as UE",
        "  participant amf as AMF",
        "  participant ausf as AUSF",
        "  ue->>amf: N1 · Registration Request",
        "  alt Passes",
        "    amf->>ausf: SBI · Authenticate",
        "    amf->>ue: N1 · Registration Accept",
        "  else Fails",
        "    amf->>ue: N1 · Registration Reject",
        "  end",
      ].join("\n"),
    );
  });
});

describe("layout", () => {
  const boxes = (expanded: Set<string>) => layoutOf(topology, viewOf(topology, expanded), expanded);
  const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it("never overlaps nodes, keeps them inside their frames, and splits lanes", () => {
    for (const level of [1, 2, 3]) {
      const expanded = groupsToDepth(topology, level);
      const layout = boxes(expanded);
      const list = Object.entries(layout.nodes);
      for (const [i, [x, a]] of list.entries()) for (const [y, b] of list.slice(i + 1)) expect(overlaps(a, b), `${x} vs ${y} at ${level}`).toBe(false);
      for (const frame of layout.frames) {
        for (const leaf of topology.children.get(frame.id) ?? []) {
          const box = layout.nodes[leaf];
          if (box === undefined) continue;
          expect(box.x >= frame.box.x && box.x + box.w <= frame.box.x + frame.box.w, `${leaf} in ${frame.id}`).toBe(true);
        }
      }
    }
    const full = boxes(groupsToDepth(topology, 9));
    const lane = (id: string) => full.lanes.find((l) => l.id === id)!.box;
    expect(lane("epc:control").y + lane("epc:control").h).toBeLessThanOrEqual(lane("epc:user").y);
    expect(full.nodes.upf!.y).toBeGreaterThan(full.buses[0]!.y);
    expect(full.buses[0]!.members).toContain("amf");
  });

  it("expanding IMS leaves the RAN and UE where they were", () => {
    const before = boxes(new Set());
    const after = boxes(new Set(["ims"]));
    expect(after.nodes.ran!.x).toBe(before.nodes.ran!.x);
    expect(after.nodes.ue!.x).toBe(before.nodes.ue!.x);
    expect(after.frames.map(({ id }) => id)).toEqual(["ims"]);
    expect(after.nodes.imscore).toBeDefined();
  });
});

describe("spec references", () => {
  it("finds every spec and clause in a citation", () => {
    expect(specRefs("TS 23.502 §4.2.2.2.2 step 3, TS 24.501 §5.5.1.2.2; TS 29.540")).toEqual([
      { spec: "23.502", clause: "4.2.2.2.2", label: "TS 23.502 §4.2.2.2.2" },
      { spec: "24.501", clause: "5.5.1.2.2", label: "TS 24.501 §5.5.1.2.2" },
      { spec: "29.540", clause: "", label: "TS 29.540" },
    ]);
    expect(specRefs("TS 23.272 Annex C")).toEqual([{ spec: "23.272", clause: "", label: "TS 23.272" }]);
  });
});
