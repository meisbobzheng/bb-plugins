import { describe, expect, it } from "vitest";
import { addMonths, monthsBetween } from "./dates";
import { compactMoney, money, parseAmount } from "./format";
import { demoData, type Grant, type Profile } from "./model";
import { allocateIsos, amtFreeIsos, exerciseCost, expected, isQualifying, rsuSettlement, saleIncome, strategies } from "./scenarios";
import { yearTax } from "./tax";
import { alerts, timeline } from "./timeline";
import { holding, nextVest, valueParts, vestedAt, vestedValue, vestingCurve } from "./vesting";
import { exitForPrice, waterfall } from "./waterfall";

const ON = "2026-12-06";
const single: Profile = { filing: "single", state: "none", wages: 210_000, otherIncome: 0, amtCredit: 0 };

const grant = (fields: Partial<Grant>): Grant => ({
  id: "G",
  label: "",
  type: "ISO",
  grantDate: "2023-03-01",
  shares: 48_000,
  strike: 1,
  vestStart: "2023-03-01",
  vestMonths: 48,
  cliffMonths: 12,
  vestEvery: 1,
  doubleTrigger: false,
  expiration: "2033-03-01",
  exerciseWindowDays: 90,
  lots: [],
  ...fields,
});

describe("dates", () => {
  it("clamps month arithmetic to the end of the month", () => {
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2023-03-01", 24)).toBe("2025-03-01");
  });
  it("counts whole months", () => {
    expect(monthsBetween("2023-03-01", "2026-12-06")).toBe(45);
    expect(monthsBetween("2023-03-15", "2023-04-14")).toBe(0);
  });
});

describe("vesting", () => {
  it("vests nothing before the cliff and the cliff slice at once", () => {
    const g = grant({});
    expect(vestedAt(g, "2024-02-29")).toBe(0);
    expect(vestedAt(g, "2024-03-01")).toBe(12_000);
    expect(vestedAt(g, "2027-03-01")).toBe(48_000);
  });
  it("vests quarterly in whole periods", () => {
    const g = grant({ vestEvery: 3 });
    expect(vestedAt(g, "2024-05-01")).toBe(12_000);
    expect(vestedAt(g, "2024-06-01")).toBe(15_000);
  });
  it("splits holdings into owned and vested options", () => {
    const g = grant({ lots: [{ id: "l", date: "2024-02-15", shares: 10_000, fmv: 1.4, election83b: null }] });
    const h = holding(g, ON);
    expect(h).toMatchObject({ vested: 45_000, owned: 10_000, ownedVested: 10_000, vestedOptions: 35_000 });
    expect(nextVest(g, ON)).toEqual({ date: "2027-01-01", shares: 1_000 });
  });
  it("draws the vesting curve up to everything granted", () => {
    const curve = vestingCurve(demoData(), 14.2, ON);
    expect(curve.vestedNow).toBeCloseTo(778_625, 0);
    expect(curve.total).toBeCloseTo(976_300, 0);
    expect(curve.points.some((point) => point.date === ON)).toBe(true);
    expect(curve.points.map((point) => point.vested)).toEqual([...curve.points.map((point) => point.vested)].sort((a, b) => a - b));
  });
  it("values the demo position at the preferred price", () => {
    const data = demoData();
    expect(vestedValue(data, 14.2, ON)).toBeCloseTo(778_625, 0);
    const parts = valueParts(data, 14.2, ON);
    expect(parts.owned).toBeCloseTo(355_000, 0);
    expect(parts.options).toBeCloseTo(423_625, 0);
  });
});

describe("tax", () => {
  it("matches a hand calculation for single wages with no state tax", () => {
    const tax = yearTax(single, 2026);
    expect(tax.regular).toBeCloseTo(39_134, 0);
    expect(tax.amt).toBe(0);
    expect(tax.socialSecurity).toBeCloseTo(11_439, 0);
    expect(tax.medicare).toBeCloseTo(3_135, 0);
  });
  it("adds California tax on the same income", () => {
    expect(yearTax({ ...single, state: "CA" }, 2026).state).toBeCloseTo(15_298.86, 1);
  });
  it("charges AMT once the ISO spread passes the crossover", () => {
    expect(yearTax(single, 2026, { isoAdjustment: 30_000 }).amt).toBe(0);
    expect(yearTax(single, 2026, { isoAdjustment: 60_000 }).amt).toBeCloseTo(0.26 * (210_000 + 60_000 - 90_100) - 39_134, 0);
  });
  it("taxes long-term gains at 15% inside the bracket and adds NIIT above the threshold", () => {
    const tax = yearTax(single, 2026, { capitalGains: 100_000 });
    expect(tax.regular - 39_134).toBeCloseTo(15_000, 0);
    expect(tax.niit).toBeCloseTo(3_800, 0);
  });
  it("uses an AMT credit only down to the tentative minimum tax", () => {
    const tax = yearTax(single, 2026, { capitalGains: 300_000 }, 500_000);
    expect(tax.amtCreditUsed).toBeGreaterThan(0);
    expect(tax.amtCreditUsed).toBeCloseTo(tax.regular - tax.tentativeMinimum, 2);
    expect(tax.amtCreditUsed).toBeLessThan(500_000);
  });
});

describe("waterfall", () => {
  const company = demoData().company;
  it("pays preferences first in a small exit", () => {
    const result = waterfall(company, 150e6);
    expect(result.commonPrice).toBe(0);
    expect(result.preferencesPaid).toBe(150e6);
  });
  it("converts every series once common beats each preference", () => {
    const result = waterfall(company, 1.5e9);
    expect(result.converting).toEqual(["Seed", "Series A", "Series B", "Series C"]);
    expect(result.commonPrice).toBeCloseTo(1.5e9 / 58e6, 4);
  });
  it("reaches the Series C price at its post-money", () => {
    expect(waterfall(company, 14.2 * 58e6).commonPrice).toBeCloseTo(14.2, 2);
    expect(exitForPrice(company, 14.2)).toBeCloseTo(14.2 * 58e6, -4);
  });
  it("lets participating preferred double dip", () => {
    const participating = { ...company, series: company.series.map((s) => ({ ...s, participating: true })) };
    expect(waterfall(participating, 1.5e9).commonPrice).toBeLessThan(waterfall(company, 1.5e9).commonPrice);
  });
  it("dilutes common with a future round", () => {
    expect(waterfall(company, 1.5e9, 0.2).commonPrice).toBeLessThan(waterfall(company, 1.5e9).commonPrice);
  });
});

describe("scenarios", () => {
  const data = demoData();
  it("classifies ISO sales", () => {
    const lot = { type: "ISO" as const, grantDate: "2023-03-01", strike: 0.85, exerciseDate: "2026-12-06", fmv: 4.1, shares: 100 };
    expect(isQualifying(lot, "2027-12-05")).toBe(false);
    expect(isQualifying(lot, "2027-12-06")).toBe(true);
    const early = saleIncome(lot, "2027-06-30", 20);
    expect(early.ordinary).toBeCloseTo(1_915, 6);
    expect(early.isoAdjustment).toBeCloseTo(-325, 6);
    const held = saleIncome(lot, "2028-01-02", 20);
    expect(held.capitalGains).toBeCloseTo(1_915, 6);
    expect(held.ordinary).toBeUndefined();
  });
  it("finds the AMT-free ISO count from the federal crossover", () => {
    const shares = amtFreeIsos(data, ON);
    expect(shares).toBeGreaterThan(9_300);
    expect(shares).toBeLessThan(9_500);
    const cost = exerciseCost(data, ON, allocateIsos(data, ON, shares));
    expect(cost.tax.amt + cost.tax.stateAmt).toBeLessThan(1);
    expect(cost.strike).toBeCloseTo(shares * 0.85, 2);
  });
  it("compares the four strategies at a $1.5B exit", () => {
    const price = waterfall(data.company, 1.5e9).commonPrice;
    const list = strategies(data, ON, { exitPrice: price, exitDate: "2028-06-30" });
    expect(list.map((s) => s.key)).toEqual(["exercise-now", "amt-free", "at-exit", "secondary"]);
    const [now, , atExit, secondary] = list;
    expect(now?.cashNow).toBeGreaterThan(now?.strikeNow ?? 0);
    expect(now?.net).toBeGreaterThan(atExit?.net ?? 0);
    expect(atExit?.cashNow).toBe(0);
    expect(secondary?.fees).toBeGreaterThan(0);
  });
  it("counts unvested shares by the exit date or in full", () => {
    const price = waterfall(data.company, 1.5e9).commonPrice;
    const net = (scope: "vested" | "by-exit" | "all") => strategies(data, ON, { exitPrice: price, exitDate: "2028-06-30", include: ["at-exit"], scope })[0]!;
    expect(net("vested").sharesSold).toBe(57_500);
    expect(net("by-exit").sharesSold).toBe(15_000 + 40_000 + 9_500);
    expect(net("all").sharesSold).toBe(15_000 + 40_000 + 12_000);
    expect(net("by-exit").net).toBeGreaterThan(net("vested").net);
    expect(net("by-exit").notes.join(" ")).toMatch(/vest before the exit/);
    const [secondary] = strategies(data, ON, { exitPrice: price, exitDate: "2028-06-30", include: ["secondary"], scope: "all" });
    expect(secondary?.sharesSold).toBe(57_500);
    expect(rsuSettlement(data, "2028-06-30", price, "all", ON).shares).toBe(6_000);
    expect(rsuSettlement(data, "2028-06-30", price, "vested", ON).shares).toBe(0);
  });
  it("loses the exercise cost in a bust", () => {
    const [now] = strategies(data, ON, { exitPrice: 0, exitDate: "2028-06-30", include: ["exercise-now"] });
    expect(now?.net).toBeLessThan(0);
  });
  it("weights outcomes by probability", () => {
    const result = expected(data, ON, { key: "at-exit", exitDate: "2028-06-30", dilution: 0 });
    expect(result.probabilityTotal).toBe(100);
    expect(result.downside).toBe(result.rows[0]?.net);
    expect(result.value).toBeGreaterThan(0);
  });
});

describe("timeline", () => {
  it("lists upcoming vests, tax dates and the AMT window in order", () => {
    const events = timeline(demoData(), ON);
    const rules = events.map((e) => e.rule);
    expect(rules).toContain("cliff");
    expect(rules).toContain("amt-window");
    expect(events.map((e) => e.date)).toEqual([...events.map((e) => e.date)].sort());
  });
  it("raises display alerts only inside each rule's window", () => {
    const list = alerts(demoData(), ON);
    expect(list.map((a) => a.rule)).toEqual(["amt-window"]);
    expect(alerts(demoData(), "2026-12-20").map((a) => a.rule)).toEqual(["amt-window", "cliff"]);
  });
});

describe("format", () => {
  it("formats and parses money", () => {
    expect(money(-1234.5)).toBe("−$1,235");
    expect(money(-0.2)).toBe("$0");
    expect(compactMoney(1.5e9)).toBe("$1.5B");
    expect(parseAmount("$1.5b")).toBe(1.5e9);
    expect(parseAmount("12,000")).toBe(12_000);
    expect(parseAmount("abc")).toBeNull();
  });
});
