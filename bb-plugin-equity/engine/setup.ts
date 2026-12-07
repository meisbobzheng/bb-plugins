import { addMonths, daysBetween, yearOf } from "./dates";
import { compactMoney, count, money } from "./format";
import { fullyDiluted, isOption, latestFmv, type EquityData, type Grant, type PricePoint, type SetupStep } from "./model";
import { vestedAt } from "./vesting";

export const SETUP_STEPS: readonly { id: SetupStep; label: string }[] = [
  { id: "start", label: "Start" },
  { id: "company", label: "Company" },
  { id: "grants", label: "Grants" },
  { id: "exercises", label: "Exercises" },
  { id: "taxes", label: "Taxes" },
  { id: "review", label: "Review" },
];

export const ISO_LIMIT = 100_000;
const STALE_409A_MONTHS = 12;
const FMV_TOLERANCE = 0.05;

export type ItemStatus = "done" | "estimate" | "missing" | "optional";
export type FindingLevel = "warning" | "info";

export interface ChecklistItem {
  key: string;
  step: SetupStep;
  label: string;
  status: ItemStatus;
}

export interface Finding {
  key: string;
  step: SetupStep;
  level: FindingLevel;
  message: string;
}

export interface SetupReview {
  items: ChecklistItem[];
  findings: Finding[];
  percent: number;
}

export const estimateKey = {
  fullyDiluted: "company.commonShares",
  vestStart: (grantId: string) => `grant:${grantId}:vestStart`,
  schedule: (grantId: string) => `grant:${grantId}:schedule`,
  expiration: (grantId: string) => `grant:${grantId}:expiration`,
  window: (grantId: string) => `grant:${grantId}:window`,
  lotFmv: (grantId: string, lotId: string) => `lot:${grantId}:${lotId}:fmv`,
};

export const exercisesAnswered = (grantId: string) => `exercises:${grantId}`;
export const TAXES_REVIEWED = "taxes";

export function describeEstimate(key: string): string {
  const [kind, id, field] = key.split(":");
  if (key === estimateKey.fullyDiluted) return "Fully diluted shares estimated from valuation ÷ price";
  if (kind === "grant" && field === "vestStart") return `${id} vesting start assumed to be the grant date`;
  if (kind === "grant" && field === "schedule") return `${id} vesting assumed 4 years with a 1-year cliff, monthly`;
  if (kind === "grant" && field === "expiration") return `${id} expiration assumed 10 years from grant`;
  if (kind === "grant" && field === "window") return `${id} post-termination window assumed 90 days`;
  if (kind === "lot") return `${id} exercise FMV taken from your 409A history`;
  return key;
}

export const fmvOn = (fmv: readonly PricePoint[], date: string): PricePoint | null =>
  [...fmv].sort((a, b) => b.date.localeCompare(a.date)).find((point) => point.date <= date) ?? null;

export const fullyDilutedFromValuation = (valuation: number, price: number) => (price > 0 ? Math.round(valuation / price) : 0);

export function isoLimitExcess(grants: readonly Grant[]): { year: number; value: number }[] {
  const byYear = new Map<number, number>();
  for (const grant of grants.filter((candidate) => candidate.type === "ISO")) {
    const every = Math.max(1, grant.vestEvery);
    for (let month = grant.cliffMonths; month <= grant.vestMonths; month += every) {
      const date = addMonths(grant.vestStart, month);
      const shares = vestedAt(grant, date) - vestedAt(grant, addMonths(grant.vestStart, month - every));
      byYear.set(yearOf(date), (byYear.get(yearOf(date)) ?? 0) + shares * grant.strike);
    }
  }
  return [...byYear].filter(([, value]) => value > ISO_LIMIT).map(([year, value]) => ({ year, value }));
}

function grantItems(data: EquityData): ChecklistItem[] {
  if (data.grants.length === 0) return [{ key: "grants", step: "grants", label: "At least one grant", status: "missing" }];
  return data.grants.map((grant) => {
    const estimates = [estimateKey.vestStart, estimateKey.schedule, estimateKey.expiration, estimateKey.window].map((key) => key(grant.id));
    const missing = isOption(grant.type) && grant.strike <= 0;
    const estimated = estimates.some((key) => data.setup.estimates.includes(key));
    return { key: `grant:${grant.id}`, step: "grants", label: `${grant.id}: ${count(grant.shares)} ${grant.type}${missing ? ", strike price" : ""}`, status: missing ? "missing" : estimated ? "estimate" : "done" };
  });
}

export function reviewSetup(data: EquityData, on: string): SetupReview {
  const { company, setup } = data;
  const fmv = latestFmv(company);
  const estimated = (key: string) => setup.estimates.includes(key);
  const items: ChecklistItem[] = [
    { key: "company.name", step: "company", label: "Company name", status: company.name.trim() === "" ? "missing" : "done" },
    { key: "company.preferred", step: "company", label: "Last round's preferred price", status: company.preferred.price > 0 ? "done" : "missing" },
    { key: "company.fmv", step: "company", label: "Latest 409A valuation", status: fmv === null ? "missing" : "done" },
    { key: "company.commonShares", step: "company", label: "Fully diluted shares", status: company.commonShares <= 0 ? "missing" : estimated(estimateKey.fullyDiluted) ? "estimate" : "done" },
    { key: "company.series", step: "company", label: "Preferred series for the waterfall", status: company.series.length > 0 ? "done" : "optional" },
    ...grantItems(data),
    ...data.grants
      .filter((grant) => grant.type !== "RSU")
      .map((grant): ChecklistItem => ({
        key: exercisesAnswered(grant.id),
        step: "exercises",
        label: `${grant.id} exercises or purchases`,
        status: grant.lots.length > 0 ? (grant.lots.some((lot) => estimated(estimateKey.lotFmv(grant.id, lot.id))) ? "estimate" : "done") : setup.confirmed.includes(exercisesAnswered(grant.id)) ? "done" : "missing",
      })),
    { key: "profile", step: "taxes", label: "Tax profile", status: data.profile.wages > 0 || setup.confirmed.includes(TAXES_REVIEWED) ? "done" : "missing" },
  ];

  const findings: Finding[] = [];
  const warn = (step: SetupStep, key: string, message: string) => findings.push({ step, key, level: "warning", message });
  if (fmv !== null && daysBetween(addMonths(fmv.date, STALE_409A_MONTHS), on) > 0) warn("company", "fmv-stale", `Your latest 409A (${fmv.date}) is over a year old; ask for the current one.`);
  if (company.preferred.price > 0 && fmv !== null && fmv.price > company.preferred.price) warn("company", "fmv-above-preferred", `The 409A (${money(fmv.price, 2)}) is above the preferred price (${money(company.preferred.price, 2)}); one of them is probably out of date.`);
  if (company.commonShares > 0 && company.series.length > 0 && fullyDiluted(company) < company.commonShares) warn("company", "fd", "Fully diluted shares are smaller than common alone.");
  for (const grant of data.grants) {
    const atGrant = fmvOn(company.fmv, grant.grantDate);
    if (grant.type === "ISO" && atGrant !== null && grant.strike > 0 && grant.strike < atGrant.price * (1 - FMV_TOLERANCE)) {
      warn("grants", `strike:${grant.id}`, `${grant.id}'s strike ${money(grant.strike, 2)} is below the ${money(atGrant.price, 2)} 409A on its grant date, so it may not qualify as an ISO.`);
    }
    if (grant.vestStart > addMonths(grant.grantDate, 12)) warn("grants", `vest:${grant.id}`, `${grant.id} starts vesting more than a year after it was granted; check the vesting start.`);
    const owned = grant.lots.reduce((sum, lot) => sum + lot.shares, 0);
    if (owned > grant.shares) warn("exercises", `over:${grant.id}`, `${grant.id} has ${count(owned)} shares exercised but only ${count(grant.shares)} granted.`);
    for (const lot of grant.lots) {
      const expected = fmvOn(company.fmv, lot.date);
      if (expected !== null && Math.abs(lot.fmv - expected.price) > expected.price * FMV_TOLERANCE) {
        warn("exercises", `lot-fmv:${lot.id}`, `${grant.id}'s ${lot.date} exercise uses ${money(lot.fmv, 2)} FMV, but the 409A then was ${money(expected.price, 2)}.`);
      }
      if (lot.election83b === null && lot.shares > vestedAt(grant, lot.date)) warn("exercises", `83b:${lot.id}`, `${grant.id}'s ${lot.date} exercise included unvested shares; record the 83(b) date if you filed one.`);
    }
  }
  for (const excess of isoLimitExcess(data.grants)) {
    warn("grants", `iso-limit:${excess.year}`, `${compactMoney(excess.value)} of ISOs first become exercisable in ${excess.year}; anything over $100K that year is treated as NSOs.`);
  }
  for (const key of setup.estimates) findings.push({ step: key.startsWith("lot:") ? "exercises" : key.startsWith("grant:") ? "grants" : "company", key: `estimate:${key}`, level: "info", message: describeEstimate(key) });

  const required = items.filter((item) => item.status !== "optional");
  const score = required.reduce((sum, item) => sum + (item.status === "done" ? 1 : item.status === "estimate" ? 0.5 : 0), 0);
  return { items, findings, percent: required.length === 0 ? 0 : Math.round((score / required.length) * 100) };
}

export const stepStatus = (review: SetupReview, step: SetupStep): ItemStatus | "warning" => {
  const items = review.items.filter((item) => item.step === step);
  if (items.some((item) => item.status === "missing")) return "missing";
  if (review.findings.some((finding) => finding.step === step && finding.level === "warning")) return "warning";
  if (items.some((item) => item.status === "estimate")) return "estimate";
  return "done";
};

export const canFinish = (review: SetupReview) =>
  ["company.name", "company.fmv"].every((key) => review.items.find((item) => item.key === key)?.status !== "missing") && review.items.some((item) => item.key.startsWith("grant:") && item.status !== "missing");
