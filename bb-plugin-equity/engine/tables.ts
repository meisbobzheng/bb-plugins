import type { FilingStatus } from "./model";

export type Brackets = readonly (readonly [ceiling: number, rate: number])[];

export interface FederalTable {
  standardDeduction: number;
  brackets: Brackets;
  capitalGains: Brackets;
  amtExemption: number;
  amtPhaseoutStart: number;
  amtPhaseoutRate: number;
  amt28Threshold: number;
  niitThreshold: number;
  additionalMedicareThreshold: number;
}

export interface CaliforniaTable {
  standardDeduction: number;
  brackets: Brackets;
  mentalHealthThreshold: number;
  amtExemption: number;
  amtPhaseoutStart: number;
  amtPhaseoutRate: number;
  amtRate: number;
}

export interface TaxTables {
  year: number;
  socialSecurityWageBase: number;
  federal: Record<FilingStatus, FederalTable>;
  california: Record<FilingStatus, CaliforniaTable>;
  sources: readonly { topic: string; citation: string; url: string }[];
}

const doubled = (brackets: Brackets): Brackets => brackets.map(([ceiling, rate]) => [ceiling * 2, rate] as const);

const CA_SINGLE_2026: Brackets = [
  [11_456, 0.01],
  [27_157, 0.02],
  [42_861, 0.04],
  [59_498, 0.06],
  [75_197, 0.08],
  [384_109, 0.093],
  [460_927, 0.103],
  [768_213, 0.113],
  [Infinity, 0.123],
];

export const TABLES_2026: TaxTables = {
  year: 2026,
  socialSecurityWageBase: 184_500,
  federal: {
    single: {
      standardDeduction: 16_100,
      brackets: [
        [12_400, 0.1],
        [50_400, 0.12],
        [105_700, 0.22],
        [201_775, 0.24],
        [256_225, 0.32],
        [640_600, 0.35],
        [Infinity, 0.37],
      ],
      capitalGains: [
        [49_450, 0],
        [545_500, 0.15],
        [Infinity, 0.2],
      ],
      amtExemption: 90_100,
      amtPhaseoutStart: 500_000,
      amtPhaseoutRate: 0.5,
      amt28Threshold: 244_500,
      niitThreshold: 200_000,
      additionalMedicareThreshold: 200_000,
    },
    joint: {
      standardDeduction: 32_200,
      brackets: [
        [24_800, 0.1],
        [100_800, 0.12],
        [211_400, 0.22],
        [403_550, 0.24],
        [512_450, 0.32],
        [768_700, 0.35],
        [Infinity, 0.37],
      ],
      capitalGains: [
        [98_900, 0],
        [613_700, 0.15],
        [Infinity, 0.2],
      ],
      amtExemption: 140_200,
      amtPhaseoutStart: 1_000_000,
      amtPhaseoutRate: 0.5,
      amt28Threshold: 244_500,
      niitThreshold: 250_000,
      additionalMedicareThreshold: 250_000,
    },
  },
  california: {
    single: {
      standardDeduction: 5_900,
      brackets: CA_SINGLE_2026,
      mentalHealthThreshold: 1_000_000,
      amtExemption: 95_902,
      amtPhaseoutStart: 359_634,
      amtPhaseoutRate: 0.25,
      amtRate: 0.07,
    },
    joint: {
      standardDeduction: 11_800,
      brackets: doubled(CA_SINGLE_2026),
      mentalHealthThreshold: 1_000_000,
      amtExemption: 127_872,
      amtPhaseoutStart: 479_512,
      amtPhaseoutRate: 0.25,
      amtRate: 0.07,
    },
  },
  sources: [
    { topic: "Federal brackets, standard deduction, capital gains, AMT", citation: "IRS Rev. Proc. 2025-32 §4.01, §4.03, §4.10, §4.14", url: "https://www.irs.gov/pub/irs-drop/rp-25-32.pdf" },
    { topic: "AMT exemption phase-out at 50%", citation: "IRC §55(d)(3) as amended by Pub. L. 119-21 §70107", url: "https://www.law.cornell.edu/uscode/text/26/55" },
    { topic: "Net investment income tax", citation: "IRC §1411 (thresholds not indexed)", url: "https://www.law.cornell.edu/uscode/text/26/1411" },
    { topic: "Additional Medicare tax", citation: "IRC §3101(b)(2)", url: "https://www.law.cornell.edu/uscode/text/26/3101" },
    { topic: "Social Security wage base", citation: "SSA 2026 COLA fact sheet", url: "https://www.ssa.gov/news/press/factsheets/colafacts2026.pdf" },
    { topic: "California brackets, standard deduction, AMT exemption", citation: "FTB 2026 indexing memo (3.4% CCPI)", url: "https://www.ftb.ca.gov/forms/2026-california-tax-rates-and-exemptions.html" },
    { topic: "California AMT exemption phase-out at 25%", citation: "Cal. Rev. & Tax. Code §17062.1", url: "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?sectionNum=17062.1&lawCode=RTC" },
    { topic: "Mental Health Services tax", citation: "Cal. Rev. & Tax. Code §17043", url: "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?sectionNum=17043&lawCode=RTC" },
  ],
};

const TABLES: readonly TaxTables[] = [TABLES_2026];

export function tablesFor(year: number): { tables: TaxTables; exact: boolean } {
  const exact = TABLES.find((tables) => tables.year === year);
  if (exact !== undefined) return { tables: exact, exact: true };
  const latest = TABLES.reduce((a, b) => (b.year > a.year ? b : a));
  return { tables: latest, exact: false };
}

export function progressive(income: number, brackets: Brackets): number {
  let tax = 0;
  let floor = 0;
  for (const [ceiling, rate] of brackets) {
    if (income <= floor) break;
    tax += (Math.min(income, ceiling) - floor) * rate;
    floor = ceiling;
  }
  return tax;
}

export function stacked(base: number, top: number, brackets: Brackets): number {
  let tax = 0;
  let floor = 0;
  for (const [ceiling, rate] of brackets) {
    const from = Math.max(floor, base);
    const to = Math.min(ceiling, base + top);
    if (to > from) tax += (to - from) * rate;
    floor = ceiling;
  }
  return tax;
}
