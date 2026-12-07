import { addMonths, yearOf } from "./dates";
import { money } from "./format";
import { isOption, latestFmv, latestMark, type EquityData, type Grant, type GrantType } from "./model";
import { ZERO_TAX, amtOwed, incrementalTax, type Income, type TaxBreakdown } from "./tax";
import { holding, vestedAt } from "./vesting";
import { waterfall } from "./waterfall";

export const SECONDARY_FEE = 0.05;

export type StrategyKey = "exercise-now" | "amt-free" | "at-exit" | "secondary";

export const STRATEGY_NAMES: Record<StrategyKey, string> = {
  "exercise-now": "Exercise now, hold",
  "amt-free": "Exercise AMT-free now",
  "at-exit": "Exercise at exit",
  secondary: "Sell on secondary now",
};

export type ShareScope = "vested" | "by-exit" | "all";

export const SCOPE_NAMES: Record<ShareScope, string> = { vested: "Vested today", "by-exit": "Vested by exit", all: "Everything granted" };

export const countedShares = (grant: Grant, on: string, saleDate: string, scope: ShareScope) => (scope === "all" ? grant.shares : vestedAt(grant, scope === "vested" ? on : saleDate));

export interface Allocation {
  grantId: string;
  shares: number;
}

export interface Strategy {
  key: StrategyKey;
  name: string;
  salePrice: number;
  saleDate: string;
  sharesSold: number;
  gross: number;
  fees: number;
  strikeNow: number;
  strikeAtSale: number;
  taxNow: TaxBreakdown;
  taxAtSale: TaxBreakdown;
  cashNow: number;
  net: number;
  notes: string[];
}

interface SaleLot {
  type: GrantType;
  grantDate: string;
  strike: number;
  exerciseDate: string;
  fmv: number;
  shares: number;
}

const addIncome = (incomes: Map<number, Required<Income>>, year: number, income: Income) => {
  const current = incomes.get(year) ?? { wages: 0, ordinary: 0, capitalGains: 0, isoAdjustment: 0 };
  incomes.set(year, {
    wages: current.wages + (income.wages ?? 0),
    ordinary: current.ordinary + (income.ordinary ?? 0),
    capitalGains: current.capitalGains + (income.capitalGains ?? 0),
    isoAdjustment: current.isoAdjustment + (income.isoAdjustment ?? 0),
  });
};

export const isQualifying = (lot: Pick<SaleLot, "grantDate" | "exerciseDate">, saleDate: string) =>
  saleDate >= addMonths(lot.exerciseDate, 12) && saleDate >= addMonths(lot.grantDate, 24);

export const qualifyingDate = (lot: Pick<SaleLot, "grantDate" | "exerciseDate">) => {
  const a = addMonths(lot.exerciseDate, 12);
  const b = addMonths(lot.grantDate, 24);
  return a > b ? a : b;
};

export function saleIncome(lot: SaleLot, saleDate: string, price: number): Income {
  const longTerm = saleDate >= addMonths(lot.exerciseDate, 12);
  const laterYear = yearOf(saleDate) > yearOf(lot.exerciseDate);
  if (lot.type === "ISO") {
    const reversal = laterYear ? -(Math.max(0, lot.fmv - lot.strike) * lot.shares) : 0;
    if (isQualifying(lot, saleDate)) return { capitalGains: (price - lot.strike) * lot.shares, isoAdjustment: reversal };
    const ordinaryPerShare = Math.max(0, Math.min(price, lot.fmv) - lot.strike);
    const rest = (price - lot.strike - ordinaryPerShare) * lot.shares;
    return longTerm
      ? { ordinary: ordinaryPerShare * lot.shares, capitalGains: rest, isoAdjustment: reversal }
      : { ordinary: ordinaryPerShare * lot.shares + rest, isoAdjustment: reversal };
  }
  const gain = (price - lot.fmv) * lot.shares;
  return longTerm ? { capitalGains: gain } : { ordinary: gain };
}

function sellableLots(grant: Grant, counted: number): SaleLot[] {
  let remaining = Math.min(grant.lots.reduce((sum, lot) => sum + lot.shares, 0), counted);
  const lots: SaleLot[] = [];
  for (const lot of [...grant.lots].sort((a, b) => a.date.localeCompare(b.date))) {
    const shares = Math.min(lot.shares, remaining);
    if (shares <= 0) break;
    remaining -= shares;
    lots.push({ type: grant.type, grantDate: grant.grantDate, strike: grant.strike, exerciseDate: lot.date, fmv: lot.fmv, shares });
  }
  return lots;
}

export interface Plan {
  key: StrategyKey;
  exerciseNow: readonly Allocation[];
  saleDate: string;
  salePrice: number;
  fee: number;
  scope?: ShareScope;
}

export function simulate(data: EquityData, on: string, plan: Plan): Strategy {
  const fmvNow = latestFmv(data.company)?.price ?? 0;
  const nowYear = yearOf(on);
  const saleYear = yearOf(plan.saleDate);
  const incomes = new Map<number, Required<Income>>();
  const notes: string[] = [];
  let strikeNow = 0;
  let strikeAtSale = 0;
  let sharesSold = 0;
  let disqualified = 0;
  let unvested = 0;

  for (const grant of data.grants) {
    if (grant.type === "RSU") continue;
    const entry = holding(grant, on);
    const counted = plan.key === "secondary" ? entry.vested : countedShares(grant, on, plan.saleDate, plan.scope ?? "vested");
    unvested += Math.max(0, counted - entry.vested);
    const now = Math.min(entry.vestedOptions, plan.exerciseNow.find((item) => item.grantId === grant.id)?.shares ?? 0);
    const lots = sellableLots(grant, counted);
    if (now > 0) {
      strikeNow += now * grant.strike;
      const spread = Math.max(0, fmvNow - grant.strike) * now;
      if (grant.type === "NSO") addIncome(incomes, nowYear, { wages: spread });
      else if (saleYear > nowYear) addIncome(incomes, nowYear, { isoAdjustment: spread });
      lots.push({ type: grant.type, grantDate: grant.grantDate, strike: grant.strike, exerciseDate: on, fmv: fmvNow, shares: now });
    }
    for (const lot of lots) {
      addIncome(incomes, saleYear, saleIncome(lot, plan.saleDate, plan.salePrice));
      sharesSold += lot.shares;
      if (lot.type === "ISO" && !isQualifying(lot, plan.saleDate) && lot.fmv > lot.strike) disqualified += lot.shares;
    }
    const atSale = isOption(grant.type) ? Math.max(0, counted - entry.owned - now) : 0;
    if (atSale > 0 && plan.salePrice > grant.strike) {
      strikeAtSale += atSale * grant.strike;
      const spread = (plan.salePrice - grant.strike) * atSale;
      addIncome(incomes, saleYear, grant.type === "NSO" ? { wages: spread } : { ordinary: spread });
      sharesSold += atSale;
      if (grant.type === "ISO") disqualified += atSale;
    }
  }

  const gross = sharesSold * plan.salePrice;
  const fees = gross * plan.fee;
  let taxNow = ZERO_TAX;
  let taxAtSale = ZERO_TAX;
  if (saleYear > nowYear) {
    taxNow = incrementalTax(data.profile, nowYear, incomes.get(nowYear) ?? {});
    taxAtSale = incrementalTax(data.profile, saleYear, incomes.get(saleYear) ?? {}, taxNow.amt);
    if (taxAtSale.amtCreditUsed >= 1) notes.push(`Recovers ${money(taxAtSale.amtCreditUsed)} of AMT as a credit`);
  } else {
    taxAtSale = incrementalTax(data.profile, saleYear, incomes.get(saleYear) ?? {});
  }
  if (unvested > 0) notes.push(`Includes ${unvested.toLocaleString("en-US")} shares that ${plan.scope === "all" ? "are unvested today, as if fully accelerated" : "vest before the exit, if you stay"}`);
  if (plan.key === "secondary" && data.grants.some((grant) => vestedAt(grant, on) < grant.shares)) notes.push("Only shares vested today can be sold");
  if (disqualified > 0) notes.push(`${disqualified.toLocaleString("en-US")} ISO shares sold as a disqualifying disposition`);
  if (plan.fee > 0) notes.push(`${Math.round(plan.fee * 100)}% platform fee; company ROFR may apply`);

  const net = gross - fees - strikeNow - strikeAtSale - taxNow.total - taxAtSale.total;
  return {
    key: plan.key,
    name: STRATEGY_NAMES[plan.key],
    salePrice: plan.salePrice,
    saleDate: plan.saleDate,
    sharesSold,
    gross,
    fees,
    strikeNow,
    strikeAtSale,
    taxNow,
    taxAtSale,
    cashNow: strikeNow + taxNow.total,
    net,
    notes,
  };
}

const isoOrder = (data: EquityData, on: string) =>
  data.grants
    .filter((grant) => grant.type === "ISO")
    .map((grant) => ({ grant, available: holding(grant, on).vestedOptions }))
    .filter((item) => item.available > 0)
    .sort((a, b) => b.grant.strike - a.grant.strike);

export function allocateIsos(data: EquityData, on: string, shares: number): Allocation[] {
  let remaining = Math.max(0, Math.floor(shares));
  const out: Allocation[] = [];
  for (const { grant, available } of isoOrder(data, on)) {
    const take = Math.min(available, remaining);
    if (take > 0) out.push({ grantId: grant.id, shares: take });
    remaining -= take;
  }
  return out;
}

export const vestedIsoOptions = (data: EquityData, on: string) => isoOrder(data, on).reduce((sum, item) => sum + item.available, 0);

export interface ExerciseCost {
  shares: number;
  strike: number;
  bargain: number;
  tax: TaxBreakdown;
  cash: number;
}

export function exerciseCost(data: EquityData, on: string, allocation: readonly Allocation[]): ExerciseCost {
  const fmv = latestFmv(data.company)?.price ?? 0;
  let strike = 0;
  let isoAdjustment = 0;
  let wages = 0;
  let shares = 0;
  for (const item of allocation) {
    const grant = data.grants.find((candidate) => candidate.id === item.grantId);
    if (grant === undefined) continue;
    shares += item.shares;
    strike += item.shares * grant.strike;
    const spread = Math.max(0, fmv - grant.strike) * item.shares;
    if (grant.type === "ISO") isoAdjustment += spread;
    else if (grant.type === "NSO") wages += spread;
  }
  const tax = incrementalTax(data.profile, yearOf(on), { isoAdjustment, wages });
  return { shares, strike, bargain: isoAdjustment + wages, tax, cash: strike + tax.total };
}

export function amtFreeIsos(data: EquityData, on: string): number {
  let low = 0;
  let high = vestedIsoOptions(data, on);
  const free = (shares: number) => amtOwed(exerciseCost(data, on, allocateIsos(data, on, shares)).tax) < 0.5;
  if (free(high)) return high;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (free(mid)) low = mid;
    else high = mid;
  }
  return low;
}

export interface StrategyOptions {
  exitPrice: number;
  exitDate: string;
  include?: readonly StrategyKey[];
  scope?: ShareScope;
}

export function strategies(data: EquityData, on: string, { exitPrice, exitDate, include, scope = "vested" }: StrategyOptions): Strategy[] {
  const wanted = (key: StrategyKey) => include === undefined || include.includes(key);
  const allVested = data.grants.filter((grant) => grant.type === "ISO" || grant.type === "NSO").map((grant) => ({ grantId: grant.id, shares: holding(grant, on).vestedOptions }));
  const out: Strategy[] = [];
  if (wanted("exercise-now")) out.push(simulate(data, on, { key: "exercise-now", exerciseNow: allVested, saleDate: exitDate, salePrice: exitPrice, fee: 0, scope }));
  if (wanted("amt-free")) {
    const free = amtFreeIsos(data, on);
    if (free > 0) out.push(simulate(data, on, { key: "amt-free", exerciseNow: allocateIsos(data, on, free), saleDate: exitDate, salePrice: exitPrice, fee: 0, scope }));
  }
  if (wanted("at-exit")) out.push(simulate(data, on, { key: "at-exit", exerciseNow: [], saleDate: exitDate, salePrice: exitPrice, fee: 0, scope }));
  const mark = latestMark(data.marks);
  if (wanted("secondary") && mark !== null) out.push(simulate(data, on, { key: "secondary", exerciseNow: [], saleDate: on, salePrice: mark.price, fee: SECONDARY_FEE }));
  return out;
}

export interface ExpectedRow {
  id: string;
  label: string;
  exit: number;
  probability: number;
  price: number;
  net: number;
}

export interface Expected {
  rows: ExpectedRow[];
  value: number;
  downside: number;
  probabilityTotal: number;
}

export function expected(data: EquityData, on: string, options: { key: StrategyKey; exitDate: string; dilution: number; probabilities?: readonly number[]; scope?: ShareScope }): Expected {
  const rows = data.outcomes.map((outcome, index) => {
    const price = waterfall(data.company, outcome.exit, options.dilution).commonPrice;
    const [strategy] = strategies(data, on, { exitPrice: price, exitDate: options.exitDate, include: [options.key], scope: options.scope });
    return { id: outcome.id, label: outcome.label, exit: outcome.exit, probability: options.probabilities?.[index] ?? outcome.probability, price, net: strategy?.net ?? 0 };
  });
  const probabilityTotal = rows.reduce((sum, row) => sum + row.probability, 0);
  const value = probabilityTotal > 0 ? rows.reduce((sum, row) => sum + (row.probability / probabilityTotal) * row.net, 0) : 0;
  const downside = rows.reduce((low, row) => Math.min(low, row.net), rows[0]?.net ?? 0);
  return { rows, value, downside, probabilityTotal };
}

export interface RsuSettlement {
  shares: number;
  gross: number;
  tax: TaxBreakdown;
}

export function rsuSettlement(data: EquityData, exitDate: string, price: number, scope: ShareScope = "by-exit", on = exitDate): RsuSettlement {
  const shares = data.grants.filter((grant) => grant.type === "RSU").reduce((sum, grant) => sum + countedShares(grant, on, exitDate, scope), 0);
  const gross = shares * price;
  return { shares, gross, tax: incrementalTax(data.profile, yearOf(exitDate), { wages: gross }) };
}
