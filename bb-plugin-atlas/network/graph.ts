import type { Plane } from "../constants.js";
import type { Arrange, Item, NetLink, NetNode, Network } from "./types.js";

export interface Topology {
  network: Network;
  nodes: Map<string, NetNode>;
  parent: Map<string, string | null>;
  children: Map<string, string[]>;
  bus: Map<string, string>;
  depth: Map<string, number>;
  order: string[];
}

export interface VisibleLink {
  id: string;
  a: string;
  b: string;
  label: string;
  plane: Plane;
  links: NetLink[];
}

export interface View {
  nodes: string[];
  links: VisibleLink[];
  rep: Map<string, string>;
}

const ids = (item: Item): string[] => {
  if (typeof item === "string") return [item];
  if ("lane" in item) return ids(item.items);
  if ("bus" in item) return item.bus.flat();
  return ("row" in item ? item.row : item.col).flatMap(ids);
};

export const memberIds = (arrange: Arrange): string[] => ids(arrange);

export function topologyOf(network: Network): Topology {
  const nodes = new Map(network.nodes.map((node) => [node.id, node]));
  const parent = new Map<string, string | null>();
  const children = new Map<string, string[]>();
  const bus = new Map<string, string>();
  const depth = new Map<string, number>();
  const order: string[] = [];
  const walk = (owner: string | null, arrange: Arrange, level: number) => {
    const visitBus = (item: Item) => {
      if (typeof item === "string") return;
      if ("lane" in item) return visitBus(item.items);
      if ("bus" in item) for (const id of item.bus.flat()) bus.set(id, owner ?? "");
      else ("row" in item ? item.row : item.col).forEach(visitBus);
    };
    visitBus(arrange);
    const members = memberIds(arrange);
    children.set(owner ?? "", members);
    for (const id of members) {
      parent.set(id, owner);
      depth.set(id, level);
      const node = nodes.get(id);
      if (node?.arrange !== undefined) walk(id, node.arrange, level + 1);
      else order.push(id);
    }
  };
  walk(null, network.root, 0);
  return { network, nodes, parent, children, bus, depth, order };
}

export function ancestors(topology: Topology, id: string): string[] {
  const out: string[] = [];
  for (let at = topology.parent.get(id) ?? null; at !== null; at = topology.parent.get(at) ?? null) out.push(at);
  return out;
}

export const isGroup = (topology: Topology, id: string): boolean => topology.nodes.get(id)?.kind === "group";

export function leavesUnder(topology: Topology, id: string): string[] {
  if (!isGroup(topology, id)) return [id];
  return (topology.children.get(id) ?? []).flatMap((child) => leavesUnder(topology, child));
}

export function groupsToDepth(topology: Topology, level: number): Set<string> {
  return new Set([...topology.nodes.values()].filter((node) => node.kind === "group" && (topology.depth.get(node.id) ?? 0) < level).map(({ id }) => id));
}

export function expansionFor(topology: Topology, leaves: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const leaf of leaves) for (const id of ancestors(topology, leaf)) out.add(id);
  return out;
}

export function viewOf(topology: Topology, expanded: ReadonlySet<string>, keep: ReadonlySet<string> | null = null): View {
  const rep = new Map<string, string>();
  const nodes: string[] = [];
  const kept = (id: string) => keep === null || leavesUnder(topology, id).some((leaf) => keep.has(leaf));
  const visit = (id: string) => {
    if (!kept(id)) return;
    if (isGroup(topology, id) && expanded.has(id)) {
      for (const child of topology.children.get(id) ?? []) visit(child);
      return;
    }
    nodes.push(id);
    for (const leaf of leavesUnder(topology, id)) rep.set(leaf, id);
  };
  for (const id of topology.children.get("") ?? []) visit(id);
  const merged = new Map<string, VisibleLink>();
  for (const link of topology.network.links) {
    if (link.via !== undefined) continue;
    const a = rep.get(link.a);
    const b = rep.get(link.b);
    if (a === undefined || b === undefined || a === b) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const entry = merged.get(key) ?? { id: key, a, b, label: "", plane: link.plane, links: [] };
    entry.links.push(link);
    merged.set(key, entry);
  }
  const links = [...merged.values()].map((entry) => {
    const labels = [...new Set(entry.links.map(({ label }) => label))];
    const label = labels.length > 3 ? `${labels.slice(0, 3).join(" · ")} +${labels.length - 3}` : labels.join(" · ");
    const plane = entry.links.some(({ plane }) => plane === "user") && entry.links.every(({ plane }) => plane !== "control") ? "user" : (entry.links[0]?.plane ?? "control");
    return { ...entry, label, plane };
  });
  return { nodes, links, rep };
}

export function directLink(topology: Topology, a: string, b: string): NetLink | undefined {
  return topology.network.links.find((link) => (link.a === a && link.b === b) || (link.a === b && link.b === a));
}

export const sameBus = (topology: Topology, a: string, b: string): boolean => topology.bus.has(a) && topology.bus.get(a) === topology.bus.get(b);

export interface Hop {
  from: string;
  to: string;
  link: NetLink | null;
}

export function routeOf(topology: Topology, from: string, to: string, via: readonly string[] | undefined): { hops: Hop[]; logical: NetLink | null; problem: string | null } {
  const direct = directLink(topology, from, to);
  const chain = via ?? (direct?.via === undefined ? undefined : direct.a === from ? direct.via : [...direct.via].reverse());
  const logical = direct?.via !== undefined ? direct : null;
  if (chain === undefined || chain.length === 0) {
    if (direct !== undefined || sameBus(topology, from, to)) return { hops: [{ from, to, link: direct ?? null }], logical, problem: null };
    return { hops: [], logical, problem: `No interface between ${from} and ${to}` };
  }
  const stops = [from, ...chain, to];
  const hops: Hop[] = [];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const x = stops[index] as string;
    const y = stops[index + 1] as string;
    const hop = directLink(topology, x, y);
    if ((hop === undefined || hop.via !== undefined) && !sameBus(topology, x, y)) return { hops, logical, problem: `No interface between ${x} and ${y} on the way from ${from} to ${to}` };
    hops.push({ from: x, to: y, link: hop?.via === undefined ? (hop ?? null) : null });
  }
  return { hops, logical, problem: null };
}
