import { z } from "zod";
import type { Branch, FlowItem, NetFlow, Step } from "./types.js";

const short = (max: number) => z.string().trim().max(max);
const nodeId = z.string().trim().min(1).max(40);

export const stepSchema: z.ZodType<Step> = z
  .object({
    from: nodeId,
    to: nodeId,
    message: short(160).min(1),
    interface: short(40).optional(),
    protocol: short(40).optional(),
    via: z.array(nodeId).max(8).optional(),
    note: short(600).optional(),
    ies: z.array(short(120)).max(12).optional(),
    spec: short(200).optional(),
    state: z.record(short(40), short(120)).optional(),
    timers: z.object({ start: z.array(short(20)).max(6).optional(), stop: z.array(short(20)).max(6).optional() }).strict().optional(),
  })
  .strict();

export const itemSchema: z.ZodType<FlowItem> = z.lazy(() => z.union([stepSchema, z.object({ fork: short(160).min(1), branches: z.array(branchSchema).min(2).max(4) }).strict()]));

export const branchSchema: z.ZodType<Branch> = z.lazy(() => z.object({ label: short(80).min(1), steps: z.array(itemSchema).min(1).max(80) }).strict());

export const flowSchema: z.ZodType<NetFlow> = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/),
    title: short(120).min(1),
    summary: short(600),
    access: short(40),
    steps: z.array(itemSchema).min(1).max(120),
    prompt: short(2000).optional(),
    createdAt: z.string().optional(),
  })
  .strict();

export const draftSchema = z
  .object({
    title: short(120).min(1),
    summary: short(600),
    access: short(40),
    steps: z.array(itemSchema).min(1).max(120),
  })
  .strict();

export const forkDraftSchema = z
  .object({
    question: short(160).min(1),
    existing: short(80).min(1),
    label: short(80).min(1),
    steps: z.array(itemSchema).min(1).max(80),
  })
  .strict();

export const jobSchema = z.object({
  id: z.string(),
  prompt: z.string(),
  kind: z.enum(["new", "fork"]),
  status: z.enum(["running", "failed", "done"]),
  error: z.string().nullable(),
  flowId: z.string().nullable(),
  startedAt: z.string(),
});
export type FlowJob = z.infer<typeof jobSchema>;
