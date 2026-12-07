import type { z } from "zod";
import type { Change } from "./changes";
import { addMonths, isIsoDay } from "./engine/dates";
import { commonFromFullyDiluted, type EquityData, type GrantType } from "./engine/model";
import { estimateKey, fmvOn, fullyDilutedFromValuation } from "./engine/setup";
import type { extractionSchema } from "./schema";

export type Extraction = z.infer<typeof extractionSchema>;
export type ExtractedGrant = Extraction["grants"][number];
export type ExtractedLot = Extraction["lots"][number];
export type Confidence = "high" | "medium" | "low";

export interface Selection {
  company: boolean;
  grants: readonly boolean[];
  lots: readonly boolean[];
}

export const selectAll = (extraction: Extraction): Selection => ({ company: true, grants: extraction.grants.map(() => true), lots: extraction.lots.map(() => true) });

const day = (value: string | null) => (value !== null && isIsoDay(value) ? value : null);
const positive = (value: number | null) => (value !== null && Number.isFinite(value) && value > 0 ? value : null);
const whole = (value: number | null) => (value !== null && Number.isInteger(value) && value >= 0 ? value : null);

export interface Converted {
  changes: Change[];
  problems: string[];
}

export function grantProblems(grant: ExtractedGrant): string[] {
  const label = grant.id.value ?? "A grant";
  const problems: string[] = [];
  if (grant.id.value === null || grant.id.value.trim() === "") problems.push("A grant needs an id.");
  if (grant.type.value === null) problems.push(`${label} needs a type.`);
  if (day(grant.grantDate.value) === null) problems.push(`${label} needs a grant date.`);
  if (positive(grant.shares.value) === null) problems.push(`${label} needs a share count.`);
  if ((grant.type.value === "ISO" || grant.type.value === "NSO") && positive(grant.strike.value) === null) problems.push(`${label} needs a strike price.`);
  return problems;
}

export function convertExtraction(extraction: Extraction, data: EquityData, selection: Selection): Converted {
  const changes: Change[] = [];
  const problems: string[] = [];
  const estimates: string[] = [];
  const { company } = extraction;

  if (selection.company) {
    const preferredPrice = positive(company.preferredPrice.value);
    const roundDate = day(company.roundDate.value);
    const preferred = { ...(preferredPrice === null ? {} : { price: preferredPrice }), ...(roundDate === null ? {} : { date: roundDate }), ...(company.round.value ? { round: company.round.value } : {}) };
    let commonShares = positive(company.fullyDilutedShares.value);
    const valuation = positive(company.postMoneyValuation.value);
    const price = preferredPrice ?? (data.company.preferred.price || null);
    if (commonShares === null && valuation !== null && price !== null && data.company.commonShares === 0) {
      commonShares = fullyDilutedFromValuation(valuation, price);
      estimates.push(estimateKey.fullyDiluted);
    }
    if (company.name.value || commonShares !== null || Object.keys(preferred).length > 0) {
      changes.push({
        op: "set_company",
        summary: "Company details from your documents",
        ...(company.name.value ? { name: company.name.value } : {}),
        ...(commonShares === null ? {} : { commonShares: commonFromFullyDiluted(data.company, commonShares) }),
        ...(Object.keys(preferred).length === 0 ? {} : { preferred }),
      });
    }
    for (const point of extraction.fmv) {
      if (day(point.date) !== null && positive(point.price) !== null) changes.push({ op: "add_fmv", summary: `409A ${point.date}`, date: point.date, price: point.price });
    }
  }

  const fmvHistory = [...data.company.fmv, ...(selection.company ? extraction.fmv.filter((point) => day(point.date) !== null) : [])];
  const grantIds = new Map<string, GrantType>(data.grants.map((grant) => [grant.id, grant.type]));
  extraction.grants.forEach((grant, index) => {
    if (selection.grants[index] !== true) return;
    const issues = grantProblems(grant);
    if (issues.length > 0) {
      problems.push(...issues);
      return;
    }
    const id = grant.id.value!.trim();
    const type = grant.type.value!;
    const grantDate = day(grant.grantDate.value)!;
    const vestStart = day(grant.vestStart.value);
    const expiration = day(grant.expiration.value);
    const vestMonths = whole(grant.vestMonths.value);
    const cliffMonths = whole(grant.cliffMonths.value);
    const vestEvery = positive(grant.vestEvery.value);
    const window = whole(grant.exerciseWindowDays.value);
    const exists = grantIds.has(id);
    if (!exists) {
      if (vestStart === null) estimates.push(estimateKey.vestStart(id));
      if (vestMonths === null || cliffMonths === null) estimates.push(estimateKey.schedule(id));
      if (expiration === null && (type === "ISO" || type === "NSO")) estimates.push(estimateKey.expiration(id));
      if (window === null && (type === "ISO" || type === "NSO")) estimates.push(estimateKey.window(id));
    }
    changes.push({
      op: "upsert_grant",
      summary: `${exists ? "Update" : "Add"} ${id}: ${grant.shares.value!.toLocaleString("en-US")} ${type}`,
      grant: {
        id,
        type,
        grantDate,
        shares: Math.round(grant.shares.value!),
        strike: type === "RSU" ? 0 : (grant.strike.value ?? 0),
        ...(vestStart === null ? (exists ? {} : { vestStart: grantDate }) : { vestStart }),
        ...(vestMonths === null ? {} : { vestMonths }),
        ...(cliffMonths === null ? {} : { cliffMonths }),
        ...(vestEvery === null ? {} : { vestEvery: Math.round(vestEvery) }),
        ...(expiration === null ? (exists ? {} : { expiration: addMonths(grantDate, 120) }) : { expiration }),
        ...(window === null ? {} : { exerciseWindowDays: window }),
        ...(grant.doubleTrigger.value === null ? {} : { doubleTrigger: grant.doubleTrigger.value }),
      },
    });
    grantIds.set(id, type);
  });

  extraction.lots.forEach((lot, index) => {
    if (selection.lots[index] !== true) return;
    const date = day(lot.date.value);
    const shares = positive(lot.shares.value);
    if (!grantIds.has(lot.grantId)) return problems.push(`An exercise refers to ${lot.grantId}, which isn't one of your grants.`);
    if (date === null || shares === null) return problems.push(`An exercise of ${lot.grantId} needs a date and share count.`);
    if (data.grants.some((grant) => grant.id === lot.grantId && grant.lots.some((existing) => existing.date === date && existing.shares === Math.round(shares)))) return;
    const id = `lot-${lot.grantId}-${date}`.toLowerCase();
    let fmv = lot.fmv.value;
    if (fmv === null) {
      fmv = fmvOn(fmvHistory, date)?.price ?? null;
      if (fmv === null) return problems.push(`Add the FMV for ${lot.grantId}'s ${date} exercise, or a 409A from before that date.`);
      estimates.push(estimateKey.lotFmv(lot.grantId, id));
    }
    changes.push({ op: "add_lot", summary: `${lot.grantId}: ${Math.round(shares).toLocaleString("en-US")} shares on ${date}`, grantId: lot.grantId, lot: { id, date, shares: Math.round(shares), fmv, election83b: day(lot.election83b.value) } });
  });

  if (estimates.length > 0) changes.push({ op: "mark_estimates", summary: `${estimates.length} value${estimates.length === 1 ? "" : "s"} filled with defaults to confirm`, add: estimates, remove: [] });
  return { changes, problems };
}

export function lowConfidenceCount(extraction: Extraction): number {
  const fields = [...Object.values(extraction.company), ...extraction.grants.flatMap((grant) => Object.values(grant)), ...extraction.lots.flatMap((lot) => [lot.date, lot.shares, lot.fmv, lot.election83b])];
  return fields.filter((item) => typeof item === "object" && item !== null && "confidence" in item && (item.confidence === "low" || item.value === null)).length;
}
