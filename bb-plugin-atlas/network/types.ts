import type { Plane } from "../constants.js";

export type NetKind = "ue" | "ran" | "nf" | "store" | "external" | "group";

export type Arrange = { row: Item[]; justify?: "start" | "center" | "end" } | { col: Item[]; justify?: "start" | "center" | "spread" } | { bus: [string[], string[]] };
export type Item = string | Arrange | Lane;
export interface Lane {
  lane: "control" | "user";
  items: Arrange;
}

export interface NetNode {
  id: string;
  label: string;
  sub: string;
  kind: NetKind;
  summary: string;
  spec: string;
  arrange?: Arrange;
}

export interface NetLink {
  id: string;
  a: string;
  b: string;
  label: string;
  plane: Plane;
  protocol: string;
  spec: string;
  via?: string[];
}

export interface Network {
  root: Arrange;
  nodes: NetNode[];
  links: NetLink[];
}

export interface Step {
  from: string;
  to: string;
  message: string;
  interface?: string;
  protocol?: string;
  via?: string[];
  note?: string;
  ies?: string[];
  spec?: string;
  state?: Record<string, string>;
  timers?: { start?: string[]; stop?: string[] };
}

export interface Fork {
  fork: string;
  branches: Branch[];
}

export interface Branch {
  label: string;
  steps: FlowItem[];
}

export type FlowItem = Step | Fork;

export interface NetFlow {
  id: string;
  title: string;
  summary: string;
  access: string;
  steps: FlowItem[];
  prompt?: string;
  createdAt?: string;
}

export const isFork = (item: FlowItem): item is Fork => "fork" in item;
