import { z } from "zod";
import { isIsoDay } from "./engine/dates";

const day = z.string().refine(isIsoDay, "expected a date like 2026-12-31");
const money = z.number().finite().min(0).max(1e13);
const count = z.number().finite().min(0).max(1e11);
const id = z.string().trim().min(1).max(40);
const label = z.string().trim().max(80);

export const profileSchema = z.object({
  filing: z.enum(["single", "joint"]),
  state: z.enum(["CA", "none"]),
  wages: money,
  otherIncome: money,
  amtCredit: money,
});

export const seriesSchema = z.object({
  id,
  name: label.min(1),
  shares: count,
  issuePrice: money,
  multiple: z.number().finite().min(0).max(10),
  participating: z.boolean(),
});

export const pricePointSchema = z.object({ date: day, price: money });

export const companySchema = z.object({
  name: label,
  commonShares: count,
  series: z.array(seriesSchema).max(30),
  preferred: z.object({ date: day.or(z.literal("")), price: money, round: label }),
  fmv: z.array(pricePointSchema).max(100),
});

export const lotSchema = z.object({
  id,
  date: day,
  shares: count.min(1),
  fmv: money,
  election83b: day.nullable(),
});

export const grantTypeSchema = z.enum(["ISO", "NSO", "RSU", "RSA"]);

export const grantSchema = z.object({
  id,
  label,
  type: grantTypeSchema,
  grantDate: day,
  shares: count.min(1),
  strike: money,
  vestStart: day,
  vestMonths: z.number().int().min(0).max(240),
  cliffMonths: z.number().int().min(0).max(120),
  vestEvery: z.number().int().min(1).max(12),
  doubleTrigger: z.boolean(),
  expiration: day,
  exerciseWindowDays: z.number().int().min(0).max(3650),
  lots: z.array(lotSchema).max(200),
});

export const markKindSchema = z.enum(["bid", "ask", "trade", "tender", "estimate"]);

export const markSchema = z.object({
  id,
  date: day,
  price: money,
  source: label.min(1),
  kind: markKindSchema,
  note: z.string().max(500).nullable(),
});

export const outcomeSchema = z.object({
  id,
  label: label.min(1),
  exit: money,
  probability: z.number().finite().min(0).max(100),
});

export const dataSchema = z.object({
  version: z.literal(1),
  demo: z.boolean(),
  profile: profileSchema,
  company: companySchema,
  grants: z.array(grantSchema).max(100),
  marks: z.array(markSchema).max(500),
  outcomes: z.array(outcomeSchema).min(1).max(12),
});

const summary = z.string().trim().min(1).max(200).describe("One short line describing the change for the user");

const grantFields = grantSchema.omit({ lots: true }).partial().extend({ id: id.describe("Existing grant id to update, or a new short id like ISO-24") });

export const changeSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set_profile"), summary, profile: profileSchema.partial() }),
  z.object({ op: z.literal("set_company"), summary, name: label.optional(), commonShares: count.optional(), preferred: companySchema.shape.preferred.partial().optional() }),
  z.object({ op: z.literal("add_fmv"), summary, date: day, price: money }),
  z.object({ op: z.literal("remove_fmv"), summary, date: day }),
  z.object({ op: z.literal("upsert_series"), summary, series: seriesSchema.partial().extend({ id }) }),
  z.object({ op: z.literal("remove_series"), summary, id }),
  z.object({ op: z.literal("upsert_grant"), summary, grant: grantFields }),
  z.object({ op: z.literal("remove_grant"), summary, id }),
  z.object({ op: z.literal("add_lot"), summary, grantId: id, lot: lotSchema.partial({ id: true, election83b: true }) }),
  z.object({ op: z.literal("remove_lot"), summary, grantId: id, lotId: id }),
  z.object({ op: z.literal("add_mark"), summary, mark: markSchema.partial({ id: true, note: true }) }),
  z.object({ op: z.literal("remove_mark"), summary, id }),
  z.object({ op: z.literal("set_outcomes"), summary, outcomes: z.array(outcomeSchema).min(1).max(12) }),
  z.object({ op: z.literal("start_fresh"), summary }),
]);

export const assistantReplySchema = z.object({
  reply: z.string().max(20_000).describe("Your answer to the user in Markdown"),
  changes: z.array(changeSchema).max(40).describe("Edits to the user's equity data; empty when the user did not ask to change anything"),
});

export function assistantJsonSchema(): string {
  const schema = z.toJSONSchema(assistantReplySchema, { target: "draft-7" });
  return JSON.stringify(schema).replaceAll('"oneOf"', '"anyOf"');
}
