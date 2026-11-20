import { isGroup, routeOf, type Topology } from "./graph.js";
import { isFork, type FlowItem, type NetFlow, type Step } from "./types.js";

export interface PathStep {
  step: Step;
  key: string;
  fork: { question: string; label: string } | null;
}

export interface FlowPath {
  id: string;
  labels: string[];
  steps: PathStep[];
}

interface Keyed {
  item: FlowItem;
  key: string;
}

const keyed = (items: readonly FlowItem[], prefix: string): Keyed[] => items.map((item, index) => ({ item, key: prefix === "" ? `${index}` : `${prefix}/${index}` }));

export function pathsOf(flow: NetFlow): FlowPath[] {
  const walk = (items: readonly Keyed[], base: PathStep[], labels: string[], id: string, entry: PathStep["fork"]): FlowPath[] => {
    const steps = [...base];
    let pending = entry;
    for (let index = 0; index < items.length; index += 1) {
      const { item, key } = items[index] as Keyed;
      if (!isFork(item)) {
        steps.push({ step: item, key, fork: pending });
        pending = null;
        continue;
      }
      const tail = items.slice(index + 1);
      return item.branches.flatMap((branch, choice) =>
        walk([...keyed(branch.steps, `${key}/${choice}`), ...tail], steps, [...labels, branch.label], id === "" ? `${choice}` : `${id}.${choice}`, { question: item.fork, label: branch.label }),
      );
    }
    return [{ id, labels, steps }];
  };
  return walk(keyed(flow.steps, ""), [], [], "", null);
}

export const pathLength = (paths: readonly FlowPath[]): number => Math.max(0, ...paths.map(({ steps }) => steps.length));

export const following = (paths: readonly FlowPath[], follow: string | null): FlowPath[] =>
  follow === null ? [...paths] : paths.filter(({ id }) => id === follow || id.startsWith(`${follow}.`));

export interface Pane {
  key: string;
  paths: FlowPath[];
  index: number;
  ended: boolean;
}

export function panesAt(paths: readonly FlowPath[], t: number): Pane[] {
  const panes = new Map<string, Pane>();
  for (const path of paths) {
    const index = Math.min(t, path.steps.length - 1);
    const key = path.steps
      .slice(0, index + 1)
      .map((step) => step.key)
      .join(",");
    const pane = panes.get(key) ?? { key, paths: [], index, ended: t > path.steps.length - 1 };
    pane.paths.push(path);
    panes.set(key, pane);
  }
  return [...panes.values()];
}

export function commonPrefix(paths: readonly FlowPath[]): string {
  const ids = paths.map(({ id }) => id.split("."));
  const first = ids[0] ?? [];
  const shared: string[] = [];
  for (let index = 0; index < first.length && ids.every((parts) => parts[index] === first[index]); index += 1) shared.push(first[index] as string);
  return shared.join(".");
}

export interface UeState {
  values: Array<{ key: string; value: string; changed: boolean }>;
  timers: Array<{ name: string; changed: boolean }>;
}

export function stateAt(path: FlowPath, t: number): UeState {
  const values = new Map<string, { value: string; at: number }>();
  const timers = new Map<string, number>();
  const last = Math.min(t, path.steps.length - 1);
  for (let index = 0; index <= last; index += 1) {
    const { step } = path.steps[index] as PathStep;
    for (const [key, value] of Object.entries(step.state ?? {})) {
      if (value === "") values.delete(key);
      else values.set(key, { value, at: index });
    }
    for (const name of step.timers?.start ?? []) timers.set(name, index);
    for (const name of step.timers?.stop ?? []) timers.delete(name);
  }
  return {
    values: [...values].map(([key, { value, at }]) => ({ key, value, changed: at === last })),
    timers: [...timers].map(([name, at]) => ({ name, changed: at === last })),
  };
}

export function participantsOf(paths: readonly FlowPath[]): Set<string> {
  const out = new Set<string>();
  for (const { steps } of paths) for (const { step } of steps) for (const id of [step.from, step.to, ...(step.via ?? [])]) out.add(id);
  return out;
}

export function checkFlow(topology: Topology, flow: NetFlow): string[] {
  const problems: string[] = [];
  const known = (id: string, where: string) => {
    if (!topology.nodes.has(id)) problems.push(`${where}: no node "${id}"`);
    else if (isGroup(topology, id)) problems.push(`${where}: "${id}" is a group; use one of ${topology.children.get(id)?.join(", ")}`);
    else return true;
    return false;
  };
  const visit = (items: readonly FlowItem[], prefix: string) => {
    if (items.length === 0) problems.push(`${prefix || "steps"}: no steps`);
    items.forEach((item, index) => {
      const where = prefix === "" ? `steps[${index}]` : `${prefix}[${index}]`;
      if (isFork(item)) {
        if (item.branches.length < 2) problems.push(`${where}: a fork needs at least two branches`);
        item.branches.forEach((branch, choice) => visit(branch.steps, `${where}.branches[${choice}].steps`));
        return;
      }
      if (item.message.trim() === "") problems.push(`${where}: no message`);
      const ends = [item.from, item.to, ...(item.via ?? [])].every((id) => known(id, where));
      if (!ends) return;
      const { problem } = routeOf(topology, item.from, item.to, item.via);
      if (problem !== null) problems.push(`${where}: ${problem}`);
    });
  };
  visit(flow.steps, "");
  return problems;
}

export function interfaceOf(topology: Topology, step: Step): string {
  if (step.interface !== undefined && step.interface !== "") return step.interface;
  const { hops, logical } = routeOf(topology, step.from, step.to, step.via);
  return logical?.label ?? hops[0]?.link?.label ?? "SBI";
}

const quote = (text: string) => text.replace(/[;#\n]/g, " ").trim();

export function mermaidOf(topology: Topology, flow: NetFlow): string {
  const used = new Set(pathsOf(flow).flatMap(({ steps }) => steps.flatMap(({ step }) => [step.from, step.to])));
  const lines = ["sequenceDiagram"];
  for (const id of topology.order.filter((leaf) => used.has(leaf))) lines.push(`  participant ${id} as ${topology.nodes.get(id)?.label ?? id}`);
  const emit = (items: readonly FlowItem[], indent: string) => {
    for (const item of items) {
      if (!isFork(item)) {
        lines.push(`${indent}${item.from}->>${item.to}: ${quote(`${interfaceOf(topology, item)} · ${item.message}`)}`);
        continue;
      }
      item.branches.forEach((branch, index) => {
        lines.push(`${indent}${index === 0 ? "alt" : "else"} ${quote(branch.label)}`);
        emit(branch.steps, `${indent}  `);
      });
      lines.push(`${indent}end`);
    }
  };
  emit(flow.steps, "  ");
  return lines.join("\n");
}
