import type { Company, Series } from "./model";

export const FUTURE_ROUND_STEP_UP = 1.5;

export interface Payout {
  series: Series;
  converts: boolean;
  preference: number;
  total: number;
}

export interface Waterfall {
  exit: number;
  commonPrice: number;
  preferencesPaid: number;
  preferenceTotal: number;
  converting: string[];
  payouts: Payout[];
  commonShares: number;
  commonTotal: number;
}

const preferenceOf = (series: Series) => series.shares * series.issuePrice * series.multiple;

export function withDilution(company: Company, dilution: number): Series[] {
  if (dilution <= 0) return company.series;
  const existing = company.commonShares + company.series.reduce((sum, series) => sum + series.shares, 0);
  const shares = (existing * dilution) / (1 - dilution);
  const issuePrice = (company.preferred.price || 1) * FUTURE_ROUND_STEP_UP;
  return [...company.series, { id: "future", name: "Future round", shares, issuePrice, multiple: 1, participating: false }];
}

export function waterfall(company: Company, exit: number, dilution = 0): Waterfall {
  const series = withDilution(company, dilution);
  const preferenceTotal = series.reduce((sum, item) => sum + preferenceOf(item), 0);
  let converting = new Set<string>();
  let price = 0;
  let paid = 0;
  for (let round = 0; round <= series.length; round += 1) {
    const holding = series.filter((item) => !converting.has(item.id));
    const preferences = holding.reduce((sum, item) => sum + preferenceOf(item), 0);
    if (exit <= preferences) {
      paid = exit;
      price = 0;
      break;
    }
    paid = preferences;
    const pool = company.commonShares + series.filter((item) => converting.has(item.id) || item.participating).reduce((sum, item) => sum + item.shares, 0);
    price = pool > 0 ? (exit - preferences) / pool : 0;
    const next = new Set(series.filter((item) => !item.participating && price > item.issuePrice * item.multiple).map((item) => item.id));
    if ([...next].every((id) => converting.has(id)) && next.size === converting.size) break;
    converting = next;
  }
  const holdingPreferences = series.filter((item) => !converting.has(item.id)).reduce((sum, item) => sum + preferenceOf(item), 0);
  const payouts = series.map((item) => {
    const converts = converting.has(item.id);
    const preference = converts ? 0 : holdingPreferences > 0 ? (preferenceOf(item) / holdingPreferences) * paid : 0;
    const common = converts || item.participating ? item.shares * price : 0;
    return { series: item, converts, preference, total: preference + common };
  });
  return {
    exit,
    commonPrice: price,
    preferencesPaid: paid,
    preferenceTotal,
    converting: series.filter((item) => converting.has(item.id)).map((item) => item.name),
    payouts,
    commonShares: company.commonShares,
    commonTotal: company.commonShares * price,
  };
}

export function exitForPrice(company: Company, price: number, dilution = 0): number {
  let low = 0;
  let high = Math.max(1e6, price * (company.commonShares + company.series.reduce((sum, item) => sum + item.shares, 0)) * 4);
  for (let step = 0; step < 60; step += 1) {
    const mid = (low + high) / 2;
    if (waterfall(company, mid, dilution).commonPrice < price) low = mid;
    else high = mid;
  }
  return high;
}
