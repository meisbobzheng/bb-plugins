export type FilingStatus = "single" | "joint";
export type StateCode = "CA" | "none";
export type GrantType = "ISO" | "NSO" | "RSU" | "RSA";
export type MarkKind = "bid" | "ask" | "trade" | "tender" | "estimate";

export interface Profile {
  filing: FilingStatus;
  state: StateCode;
  wages: number;
  otherIncome: number;
  amtCredit: number;
}

export interface Series {
  id: string;
  name: string;
  shares: number;
  issuePrice: number;
  multiple: number;
  participating: boolean;
}

export interface PricePoint {
  date: string;
  price: number;
}

export interface Company {
  name: string;
  commonShares: number;
  series: Series[];
  preferred: PricePoint & { round: string };
  fmv: PricePoint[];
}

export interface Lot {
  id: string;
  date: string;
  shares: number;
  fmv: number;
  election83b: string | null;
}

export interface Grant {
  id: string;
  label: string;
  type: GrantType;
  grantDate: string;
  shares: number;
  strike: number;
  vestStart: string;
  vestMonths: number;
  cliffMonths: number;
  vestEvery: number;
  doubleTrigger: boolean;
  expiration: string;
  exerciseWindowDays: number;
  lots: Lot[];
}

export interface Mark {
  id: string;
  date: string;
  price: number;
  source: string;
  kind: MarkKind;
  note: string | null;
}

export interface Outcome {
  id: string;
  label: string;
  exit: number;
  probability: number;
}

export type SetupStep = "start" | "company" | "grants" | "exercises" | "taxes" | "review";

export interface Setup {
  status: "in-progress" | "done";
  step: SetupStep;
  estimates: string[];
  confirmed: string[];
}

export interface EquityData {
  version: 1;
  demo: boolean;
  setup: Setup;
  profile: Profile;
  company: Company;
  grants: Grant[];
  marks: Mark[];
  outcomes: Outcome[];
}

export const GRANT_TYPES: readonly GrantType[] = ["ISO", "NSO", "RSU", "RSA"];
export const MARK_KINDS: readonly MarkKind[] = ["bid", "ask", "trade", "tender", "estimate"];

export const isOption = (type: GrantType) => type === "ISO" || type === "NSO";

export const preferredShares = (company: Company) => company.series.reduce((sum, series) => sum + series.shares, 0);

export const fullyDiluted = (company: Company) => company.commonShares + preferredShares(company);

export const commonFromFullyDiluted = (company: Company, total: number) => Math.max(0, Math.round(total) - preferredShares(company));

export const latestFmv = (company: Company): PricePoint | null =>
  company.fmv.reduce<PricePoint | null>((latest, point) => (latest === null || point.date > latest.date ? point : latest), null);

export const latestMark = (marks: readonly Mark[]): Mark | null =>
  marks.reduce<Mark | null>((latest, mark) => (latest === null || mark.date > latest.date ? mark : latest), null);

export const DEFAULT_OUTCOMES: Outcome[] = [
  { id: "bust", label: "Bust", exit: 150e6, probability: 25 },
  { id: "soft", label: "Soft landing", exit: 600e6, probability: 25 },
  { id: "base", label: "Base", exit: 1.5e9, probability: 30 },
  { id: "ipo", label: "IPO", exit: 4e9, probability: 15 },
  { id: "moon", label: "Moon", exit: 10e9, probability: 5 },
];

export function emptyData(): EquityData {
  return {
    version: 1,
    demo: false,
    setup: { status: "in-progress", step: "start", estimates: [], confirmed: [] },
    profile: { filing: "single", state: "CA", wages: 0, otherIncome: 0, amtCredit: 0 },
    company: { name: "", commonShares: 0, series: [], preferred: { date: "", price: 0, round: "" }, fmv: [] },
    grants: [],
    marks: [],
    outcomes: DEFAULT_OUTCOMES.map((outcome) => ({ ...outcome })),
  };
}

const grant = (fields: Omit<Grant, "vestStart" | "vestMonths" | "cliffMonths" | "vestEvery" | "doubleTrigger" | "expiration" | "exerciseWindowDays" | "lots"> & Partial<Grant>): Grant => ({
  vestStart: fields.grantDate,
  vestMonths: 48,
  cliffMonths: 12,
  vestEvery: 1,
  doubleTrigger: false,
  expiration: `${Number(fields.grantDate.slice(0, 4)) + 10}${fields.grantDate.slice(4)}`,
  exerciseWindowDays: 90,
  lots: [],
  ...fields,
});

export function demoData(): EquityData {
  return {
    version: 1,
    demo: true,
    setup: { status: "done", step: "review", estimates: [], confirmed: [] },
    profile: { filing: "single", state: "CA", wages: 210_000, otherIncome: 0, amtCredit: 0 },
    company: {
      name: "Halcyon Robotics",
      commonShares: 24_000_000,
      series: [
        { id: "seed", name: "Seed", shares: 8_000_000, issuePrice: 0.6, multiple: 1, participating: false },
        { id: "a", name: "Series A", shares: 10_000_000, issuePrice: 2.1, multiple: 1, participating: false },
        { id: "b", name: "Series B", shares: 9_000_000, issuePrice: 6.4, multiple: 1, participating: false },
        { id: "c", name: "Series C", shares: 7_000_000, issuePrice: 14.2, multiple: 1, participating: false },
      ],
      preferred: { date: "2026-08-12", price: 14.2, round: "Series C" },
      fmv: [
        { date: "2022-06-01", price: 0.32 },
        { date: "2023-03-01", price: 0.85 },
        { date: "2024-01-15", price: 1.4 },
        { date: "2025-01-20", price: 2.9 },
        { date: "2025-10-01", price: 3.6 },
        { date: "2026-09-30", price: 4.1 },
      ],
    },
    grants: [
      grant({ id: "EE-22", label: "Early exercise", type: "ISO", grantDate: "2022-06-01", shares: 15_000, strike: 0.32, lots: [{ id: "lot-ee22", date: "2022-06-10", shares: 15_000, fmv: 0.32, election83b: "2022-06-20" }] }),
      grant({ id: "ISO-23", label: "New hire", type: "ISO", grantDate: "2023-03-01", shares: 40_000, strike: 0.85, lots: [{ id: "lot-iso23", date: "2024-02-15", shares: 10_000, fmv: 1.4, election83b: null }] }),
      grant({ id: "NSO-25", label: "Refresh", type: "NSO", grantDate: "2025-04-01", shares: 12_000, strike: 2.9 }),
      grant({ id: "RSU-26", label: "Promotion", type: "RSU", grantDate: "2026-01-15", shares: 6_000, strike: 0, doubleTrigger: true }),
    ],
    marks: [
      { id: "m1", date: "2025-02-10", price: 6.8, source: "Caplight", kind: "estimate", note: null },
      { id: "m2", date: "2025-05-22", price: 7.4, source: "Forge", kind: "bid", note: null },
      { id: "m3", date: "2025-08-30", price: 8.1, source: "Hiive", kind: "ask", note: null },
      { id: "m4", date: "2025-11-14", price: 8.9, source: "Forge", kind: "trade", note: null },
      { id: "m5", date: "2026-02-03", price: 9.6, source: "Hiive", kind: "bid", note: null },
      { id: "m6", date: "2026-05-15", price: 10.25, source: "Company tender", kind: "tender", note: null },
      { id: "m7", date: "2026-09-18", price: 11.2, source: "Caplight", kind: "estimate", note: null },
      { id: "m8", date: "2026-11-21", price: 11.6, source: "Hiive", kind: "bid", note: null },
    ],
    outcomes: DEFAULT_OUTCOMES.map((outcome) => ({ ...outcome })),
  };
}
