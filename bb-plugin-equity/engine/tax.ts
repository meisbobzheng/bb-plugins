import type { Profile } from "./model";
import { progressive, stacked, tablesFor } from "./tables";

export interface Income {
  wages?: number;
  ordinary?: number;
  capitalGains?: number;
  isoAdjustment?: number;
}

export interface TaxBreakdown {
  federal: number;
  amt: number;
  niit: number;
  medicare: number;
  socialSecurity: number;
  state: number;
  stateAmt: number;
  amtCreditUsed: number;
  total: number;
}

export interface YearTax extends TaxBreakdown {
  regular: number;
  tentativeMinimum: number;
}

const KEYS = ["federal", "amt", "niit", "medicare", "socialSecurity", "state", "stateAmt", "amtCreditUsed", "total"] as const;

export const ZERO_TAX: TaxBreakdown = { federal: 0, amt: 0, niit: 0, medicare: 0, socialSecurity: 0, state: 0, stateAmt: 0, amtCreditUsed: 0, total: 0 };

export function yearTax(profile: Profile, year: number, extra: Income = {}, amtCredit = 0): YearTax {
  const { tables } = tablesFor(year);
  const fed = tables.federal[profile.filing];
  const wages = profile.wages + (extra.wages ?? 0);
  const ordinaryIncome = wages + profile.otherIncome + (extra.ordinary ?? 0);
  const gains = extra.capitalGains ?? 0;
  const positiveGains = Math.max(0, gains);
  const agi = Math.max(0, ordinaryIncome + gains);

  const ordinaryTaxable = Math.max(0, ordinaryIncome - fed.standardDeduction);
  const gainsTaxable = Math.max(0, positiveGains - Math.max(0, fed.standardDeduction - ordinaryIncome));
  const regular = progressive(ordinaryTaxable, fed.brackets) + stacked(ordinaryTaxable, gainsTaxable, fed.capitalGains);

  const amti = Math.max(0, agi + (extra.isoAdjustment ?? 0));
  const exemption = Math.max(0, fed.amtExemption - fed.amtPhaseoutRate * Math.max(0, amti - fed.amtPhaseoutStart));
  const amtBase = Math.max(0, amti - exemption);
  const amtGains = Math.min(positiveGains, amtBase);
  const amtOrdinary = amtBase - amtGains;
  const tentativeMinimum = Math.min(amtOrdinary, fed.amt28Threshold) * 0.26 + Math.max(0, amtOrdinary - fed.amt28Threshold) * 0.28 + stacked(amtOrdinary, amtGains, fed.capitalGains);
  const amt = Math.max(0, tentativeMinimum - regular);
  const amtCreditUsed = Math.min(Math.max(0, amtCredit), Math.max(0, regular - tentativeMinimum));

  const niit = 0.038 * Math.max(0, Math.min(positiveGains, agi - fed.niitThreshold));
  const socialSecurity = 0.062 * Math.min(wages, tables.socialSecurityWageBase);
  const medicare = 0.0145 * wages + 0.009 * Math.max(0, wages - fed.additionalMedicareThreshold);

  let state = 0;
  let stateAmt = 0;
  if (profile.state === "CA") {
    const ca = tables.california[profile.filing];
    const caTaxable = Math.max(0, agi - ca.standardDeduction);
    state = progressive(caTaxable, ca.brackets) + 0.01 * Math.max(0, caTaxable - ca.mentalHealthThreshold);
    const caAmti = Math.max(0, agi + (extra.isoAdjustment ?? 0));
    const caExemption = Math.max(0, ca.amtExemption - ca.amtPhaseoutRate * Math.max(0, caAmti - ca.amtPhaseoutStart));
    stateAmt = Math.max(0, ca.amtRate * Math.max(0, caAmti - caExemption) - progressive(caTaxable, ca.brackets));
  }

  const federal = regular - amtCreditUsed;
  const total = federal + amt + niit + medicare + socialSecurity + state + stateAmt;
  return { federal, amt, niit, medicare, socialSecurity, state, stateAmt, amtCreditUsed, total, regular, tentativeMinimum };
}

export function minus(a: TaxBreakdown, b: TaxBreakdown): TaxBreakdown {
  const out = { ...ZERO_TAX };
  for (const key of KEYS) out[key] = a[key] - b[key];
  return out;
}

export function plus(a: TaxBreakdown, b: TaxBreakdown): TaxBreakdown {
  const out = { ...ZERO_TAX };
  for (const key of KEYS) out[key] = a[key] + b[key];
  return out;
}

export function incrementalTax(profile: Profile, year: number, extra: Income, amtCredit = 0): TaxBreakdown {
  return minus(yearTax(profile, year, extra, amtCredit), yearTax(profile, year));
}

export const amtOwed = (tax: TaxBreakdown) => tax.amt + tax.stateAmt;
