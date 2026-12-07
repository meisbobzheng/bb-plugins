import type { z } from "zod";
import { addMonths } from "./engine/dates";
import { emptyData, type EquityData, type Grant } from "./engine/model";
import type { changeSchema } from "./schema";

export type Change = z.infer<typeof changeSchema>;

export class ChangeError extends Error {}

const byDate = <T extends { date: string }>(items: T[]) => items.sort((a, b) => a.date.localeCompare(b.date));

function newGrant(fields: Extract<Change, { op: "upsert_grant" }>["grant"]): Grant {
  const { id, type, grantDate, shares } = fields;
  if (type === undefined || grantDate === undefined || shares === undefined) throw new ChangeError(`New grant ${id} needs a type, grant date and share count.`);
  return {
    id,
    label: fields.label ?? "",
    type,
    grantDate,
    shares,
    strike: fields.strike ?? 0,
    vestStart: fields.vestStart ?? grantDate,
    vestMonths: fields.vestMonths ?? 48,
    cliffMonths: fields.cliffMonths ?? 12,
    vestEvery: fields.vestEvery ?? 1,
    doubleTrigger: fields.doubleTrigger ?? type === "RSU",
    expiration: fields.expiration ?? addMonths(grantDate, 120),
    exerciseWindowDays: fields.exerciseWindowDays ?? 90,
    lots: [],
  };
}

const findGrant = (data: EquityData, id: string) => {
  const grant = data.grants.find((candidate) => candidate.id === id);
  if (grant === undefined) throw new ChangeError(`No grant ${id}.`);
  return grant;
};

export function applyChange(data: EquityData, change: Change, newId: (prefix: string) => string): EquityData {
  const next: EquityData = structuredClone(data);
  switch (change.op) {
    case "set_profile":
      next.profile = { ...next.profile, ...change.profile };
      break;
    case "set_company":
      if (change.name !== undefined) next.company.name = change.name;
      if (change.commonShares !== undefined) next.company.commonShares = change.commonShares;
      if (change.preferred !== undefined) next.company.preferred = { ...next.company.preferred, ...change.preferred };
      break;
    case "add_fmv":
      next.company.fmv = byDate([...next.company.fmv.filter((point) => point.date !== change.date), { date: change.date, price: change.price }]);
      break;
    case "remove_fmv":
      next.company.fmv = next.company.fmv.filter((point) => point.date !== change.date);
      break;
    case "upsert_series": {
      const index = next.company.series.findIndex((series) => series.id === change.series.id);
      if (index >= 0) next.company.series[index] = { ...next.company.series[index]!, ...change.series };
      else {
        const { id, name, shares, issuePrice } = change.series;
        if (name === undefined || shares === undefined || issuePrice === undefined) throw new ChangeError(`New series ${id} needs a name, share count and issue price.`);
        next.company.series.push({ id, name, shares, issuePrice, multiple: change.series.multiple ?? 1, participating: change.series.participating ?? false });
      }
      break;
    }
    case "remove_series":
      next.company.series = next.company.series.filter((series) => series.id !== change.id);
      break;
    case "upsert_grant": {
      const index = next.grants.findIndex((grant) => grant.id === change.grant.id);
      if (index >= 0) next.grants[index] = { ...next.grants[index]!, ...change.grant };
      else next.grants.push(newGrant(change.grant));
      break;
    }
    case "remove_grant":
      findGrant(next, change.id);
      next.grants = next.grants.filter((grant) => grant.id !== change.id);
      break;
    case "add_lot": {
      const grant = findGrant(next, change.grantId);
      const { date, shares, fmv } = change.lot;
      if (date === undefined || shares === undefined || fmv === undefined) throw new ChangeError(`An exercise for ${grant.id} needs a date, share count and FMV.`);
      grant.lots = byDate([...grant.lots, { id: change.lot.id ?? newId("lot"), date, shares, fmv, election83b: change.lot.election83b ?? null }]);
      break;
    }
    case "remove_lot": {
      const grant = findGrant(next, change.grantId);
      grant.lots = grant.lots.filter((lot) => lot.id !== change.lotId);
      break;
    }
    case "add_mark": {
      const { date, price, source, kind } = change.mark;
      if (date === undefined || price === undefined || source === undefined || kind === undefined) throw new ChangeError("A secondary quote needs a date, price, source and kind.");
      next.marks = byDate([...next.marks, { id: change.mark.id ?? newId("mark"), date, price, source, kind, note: change.mark.note ?? null }]);
      break;
    }
    case "remove_mark":
      next.marks = next.marks.filter((mark) => mark.id !== change.id);
      break;
    case "set_outcomes":
      next.outcomes = change.outcomes;
      break;
    case "start_fresh":
      return emptyData();
    case "mark_estimates":
      next.setup.estimates = [...new Set([...next.setup.estimates.filter((key) => !change.remove.includes(key)), ...change.add])];
      break;
  }
  return next;
}

export function applyChanges(data: EquityData, changes: readonly Change[], newId: (prefix: string) => string): EquityData {
  return changes.reduce((current, change) => applyChange(current, change, newId), data);
}
