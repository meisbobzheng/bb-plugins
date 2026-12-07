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

export const setupStepSchema = z.enum(["start", "company", "grants", "exercises", "taxes", "review"]);

export const setupSchema = z.object({
  status: z.enum(["in-progress", "done"]),
  step: setupStepSchema,
  estimates: z.array(z.string().max(120)).max(200),
  confirmed: z.array(z.string().max(120)).max(200),
});

export const dataSchema = z.object({
  version: z.literal(1),
  demo: z.boolean(),
  setup: setupSchema.default({ status: "done", step: "review", estimates: [], confirmed: [] }),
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
  z.object({ op: z.literal("mark_estimates"), summary, add: z.array(z.string().max(120)).max(50), remove: z.array(z.string().max(120)).max(50) }),
]);

export const assistantReplySchema = z.object({
  reply: z.string().max(20_000).describe("Your answer to the user in Markdown"),
  changes: z.array(changeSchema).max(40).describe("Edits to the user's equity data; empty when the user did not ask to change anything"),
});

const confidenceSchema = z.enum(["high", "medium", "low"]);

const field = <T extends z.ZodType>(value: T, what: string) =>
  z.object({
    value: value.nullable().describe(what),
    confidence: confidenceSchema,
    source: z.string().max(300).describe('Where the value came from: file name and the exact text, e.g. \'grant.pdf p.1 "Exercise Price: $0.85"\'. Empty when missing.'),
  });

const dateText = z.string().max(10);

export const extractionSchema = z.object({
  company: z.object({
    name: field(z.string().max(80), "Company name"),
    round: field(z.string().max(80), "Latest priced round, e.g. Series C"),
    preferredPrice: field(z.number(), "Price per share of the latest preferred round"),
    roundDate: field(dateText, "Date of the latest round, YYYY-MM-DD"),
    postMoneyValuation: field(z.number(), "Post-money valuation of the latest round in dollars"),
    fullyDilutedShares: field(z.number(), "Fully diluted share count"),
  }),
  fmv: z.array(z.object({ date: dateText, price: z.number(), source: z.string().max(300) })).max(40).describe("409A fair market values with their dates"),
  grants: z
    .array(
      z.object({
        id: field(z.string().max(40), "Existing grant id when the document matches one, otherwise a new id like ISO-23 (type and two-digit grant year)"),
        type: field(grantTypeSchema, "ISO, NSO, RSU, or RSA"),
        grantDate: field(dateText, "Grant date, YYYY-MM-DD"),
        shares: field(z.number(), "Total shares or units granted"),
        strike: field(z.number(), "Exercise price per share, or purchase price for an RSA; 0 for RSUs"),
        vestStart: field(dateText, "Vesting commencement date, YYYY-MM-DD"),
        vestMonths: field(z.number(), "Total vesting months"),
        cliffMonths: field(z.number(), "Cliff months"),
        vestEvery: field(z.number(), "Months between vests after the cliff: 1 monthly, 3 quarterly, 12 yearly"),
        expiration: field(dateText, "Expiration date, YYYY-MM-DD"),
        exerciseWindowDays: field(z.number(), "Days to exercise after leaving"),
        doubleTrigger: field(z.boolean(), "RSUs only: settles at a liquidity event"),
      }),
    )
    .max(40),
  lots: z
    .array(
      z.object({
        grantId: z.string().max(40).describe("Id of the grant this exercise belongs to, matching an id in grants or the user's data"),
        date: field(dateText, "Exercise or purchase date, YYYY-MM-DD"),
        shares: field(z.number(), "Shares exercised"),
        fmv: field(z.number(), "Fair market value per share on the exercise date"),
        election83b: field(dateText, "Date an 83(b) election was filed, YYYY-MM-DD"),
      }),
    )
    .max(100),
  notes: z.string().max(2000).describe("Anything you could not read or that the user should check, in one or two sentences"),
});

export const toJsonSchema = (schema: z.ZodType) => JSON.stringify(z.toJSONSchema(schema, { target: "draft-7" })).replaceAll('"oneOf"', '"anyOf"');

export const assistantJsonSchema = () => toJsonSchema(assistantReplySchema);
