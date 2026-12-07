import { addMonths, monthsBetween } from "./dates";
import { isOption, type EquityData, type Grant } from "./model";

export interface Holding {
  grant: Grant;
  vested: number;
  unvested: number;
  owned: number;
  ownedVested: number;
  vestedOptions: number;
}

export function vestedAt(grant: Grant, on: string): number {
  const months = monthsBetween(grant.vestStart, on);
  if (months < grant.cliffMonths || months < 0) return 0;
  if (months >= grant.vestMonths) return grant.shares;
  const every = Math.max(1, grant.vestEvery);
  const periods = Math.floor(months / every) * every;
  return Math.floor((grant.shares * periods) / grant.vestMonths);
}

export const ownedShares = (grant: Grant) => grant.lots.reduce((sum, lot) => sum + lot.shares, 0);

export function holding(grant: Grant, on: string): Holding {
  const vested = vestedAt(grant, on);
  const owned = ownedShares(grant);
  const ownedVested = Math.min(owned, vested);
  return { grant, vested, unvested: grant.shares - vested, owned, ownedVested, vestedOptions: isOption(grant.type) ? Math.max(0, vested - owned) : 0 };
}

export const holdings = (data: EquityData, on: string) => data.grants.map((grant) => holding(grant, on));

export function holdingValue(entry: Holding, price: number): number {
  if (entry.grant.type === "RSU") return entry.vested * price;
  return entry.ownedVested * price + entry.vestedOptions * Math.max(0, price - entry.grant.strike);
}

export const vestedValue = (data: EquityData, price: number, on: string) => holdings(data, on).reduce((sum, entry) => sum + holdingValue(entry, price), 0);

export const fullVestDate = (data: EquityData) =>
  data.grants.reduce((latest, grant) => {
    const end = addMonths(grant.vestStart, grant.vestMonths);
    return end > latest ? end : latest;
  }, "");

export interface ValueParts {
  owned: number;
  options: number;
  rsus: number;
  total: number;
}

export function valueParts(data: EquityData, price: number, on: string): ValueParts {
  const parts = { owned: 0, options: 0, rsus: 0, total: 0 };
  for (const entry of holdings(data, on)) {
    if (entry.grant.type === "RSU") parts.rsus += entry.vested * price;
    else {
      parts.owned += entry.ownedVested * price;
      parts.options += entry.vestedOptions * Math.max(0, price - entry.grant.strike);
    }
  }
  parts.total = parts.owned + parts.options + parts.rsus;
  return parts;
}

export function nextVest(grant: Grant, after: string): { date: string; shares: number } | null {
  const every = Math.max(1, grant.vestEvery);
  for (let month = Math.max(grant.cliffMonths, 0); month <= grant.vestMonths; month += every) {
    const date = addMonths(grant.vestStart, month);
    if (date <= after) continue;
    const shares = vestedAt(grant, date) - vestedAt(grant, addMonths(grant.vestStart, month - every));
    if (shares > 0) return { date, shares };
  }
  return null;
}

export interface VestPoint {
  date: string;
  vested: number;
}

export interface VestingCurve {
  points: VestPoint[];
  total: number;
  vestedNow: number;
  from: string;
  to: string;
}

export function vestingCurve(data: EquityData, price: number, on: string): VestingCurve {
  const starts = data.grants.map((grant) => grant.vestStart).sort();
  const end = fullVestDate(data);
  const from = `${(starts[0] ?? on).slice(0, 7)}-01`;
  const to = addMonths(end > on ? end : on, 1);
  const points: VestPoint[] = [];
  for (let date = from; date <= to; date = addMonths(date, 1)) points.push({ date, vested: vestedValue(data, price, date) });
  if (on >= from && on <= to && !points.some((point) => point.date === on)) points.splice(points.findIndex((point) => point.date > on), 0, { date: on, vested: vestedValue(data, price, on) });
  return { points, total: vestedValue(data, price, to), vestedNow: vestedValue(data, price, on), from, to };
}
