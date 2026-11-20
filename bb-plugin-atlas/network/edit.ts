import { isFork, type FlowItem, type NetFlow } from "./types.js";

export interface Located {
  list: FlowItem[];
  index: number;
}

export function locate(items: FlowItem[], key: string): Located | null {
  const parts = key.split("/").map(Number);
  let list = items;
  for (let at = 0; at < parts.length; at += 2) {
    const index = parts[at] as number;
    const item = list[index];
    if (item === undefined) return null;
    if (at === parts.length - 1) return isFork(item) ? null : { list, index };
    const branch = isFork(item) ? item.branches[parts[at + 1] as number] : undefined;
    if (branch === undefined) return null;
    list = branch.steps;
  }
  return null;
}

export function prefixTo(flow: NetFlow, key: string): FlowItem[] {
  const out: FlowItem[] = [];
  const parts = key.split("/").map(Number);
  let list = flow.steps;
  for (let at = 0; at < parts.length; at += 2) {
    const index = parts[at] as number;
    out.push(...list.slice(0, at === parts.length - 1 ? index + 1 : index));
    const item = list[index];
    if (item === undefined || !isFork(item)) break;
    list = item.branches[parts[at + 1] as number]?.steps ?? [];
  }
  return out;
}

export function forkAt(flow: NetFlow, key: string, fork: { question: string; existing: string; label: string; steps: FlowItem[] }): NetFlow {
  const copy = structuredClone(flow);
  const found = locate(copy.steps, key);
  if (found === null) throw new Error(`No step ${key} in ${flow.title}.`);
  const tail = found.list.slice(found.index + 1);
  const only = tail.length === 1 ? tail[0] : undefined;
  if (only !== undefined && isFork(only)) only.branches.push({ label: fork.label, steps: fork.steps });
  else if (tail.length === 0) found.list.push(...fork.steps);
  else found.list.splice(found.index + 1, tail.length, { fork: fork.question, branches: [{ label: fork.existing, steps: tail }, { label: fork.label, steps: fork.steps }] });
  return copy;
}
