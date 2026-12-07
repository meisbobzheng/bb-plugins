import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { addMonths, isIsoDay } from "./engine/dates";
import { compactMoney, count, money } from "./engine/format";
import { latestFmv, latestMark, type EquityData } from "./engine/model";
import { allocateIsos, amtFreeIsos, exerciseCost, rsuSettlement, SCOPE_NAMES, strategies, vestedIsoOptions, type Allocation, type ShareScope } from "./engine/scenarios";
import type { TaxBreakdown } from "./engine/tax";
import { tablesFor } from "./engine/tables";
import { alerts } from "./engine/timeline";
import { fullVestDate, holdings, vestedValue } from "./engine/vesting";
import { exitForPrice, waterfall } from "./engine/waterfall";

export const POSITION_TOOL = "equity_position";
export const SCENARIO_TOOL = "equity_scenario";
export const TAX_TOOL = "equity_tax";

const NOT_SET_UP = "The user has not entered any equity data yet. Ask them to open the Equity page in the bb sidebar.";

const taxLine = (tax: TaxBreakdown) =>
  [
    ["federal", tax.federal],
    ["AMT", tax.amt],
    ["NIIT", tax.niit],
    ["Medicare", tax.medicare],
    ["Social Security", tax.socialSecurity],
    ["state", tax.state],
    ["state AMT", tax.stateAmt],
  ]
    .filter(([, value]) => Math.abs(value as number) >= 1)
    .map(([name, value]) => `${name} ${money(value as number)}`)
    .join(", ") || "none";

export function describePosition(data: EquityData, on: string): string {
  const fmv = latestFmv(data.company);
  const mark = latestMark(data.marks);
  const bases = [
    `preferred ${money(data.company.preferred.price, 2)} (${data.company.preferred.round || "last round"}, ${data.company.preferred.date || "undated"})`,
    fmv === null ? null : `409A ${money(fmv.price, 2)} (${fmv.date})`,
    mark === null ? null : `secondary ${money(mark.price, 2)} (${mark.source} ${mark.kind}, ${mark.date})`,
  ].filter((part) => part !== null);
  const values = [
    `at preferred ${money(vestedValue(data, data.company.preferred.price, on))}`,
    fmv === null ? null : `at 409A ${money(vestedValue(data, fmv.price, on))}`,
    mark === null ? null : `at secondary ${money(vestedValue(data, mark.price, on))}`,
  ].filter((part) => part !== null);
  const rows = holdings(data, on).map(({ grant, vested, owned, vestedOptions }) =>
    `${grant.id}\t${grant.type}${grant.doubleTrigger ? " double-trigger" : ""}\tgranted ${grant.grantDate}\t${count(grant.shares)} sh\tstrike ${money(grant.strike, 2)}\tvested ${count(vested)}\texercised ${count(owned)}\tvested unexercised ${count(vestedOptions)}`,
  );
  const end = fullVestDate(data) || on;
  const upcoming = alerts(data, on).map((alert) => `- ${alert.date} (${alert.days} days): ${alert.title}. ${alert.detail}`);
  return [
    `${data.company.name || "Company"}${data.demo ? " (demo data, not the user's real numbers)" : ""} as of ${on}`,
    `Prices: ${bases.join("; ")}`,
    `Vested value: ${values.join("; ")}`,
    `Unvested at preferred: ${money(vestedValue(data, data.company.preferred.price, end) - vestedValue(data, data.company.preferred.price, on))}${end > on ? `, fully vested ${end}` : ""}`,
    `Tax profile: ${data.profile.filing}, ${data.profile.state === "none" ? "no state income tax" : data.profile.state}, ${money(data.profile.wages)} wages`,
    "",
    "Grants:",
    ...rows,
    ...(upcoming.length === 0 ? [] : ["", "Coming up:", ...upcoming]),
  ].join("\n");
}

export function describeScenario(data: EquityData, on: string, input: { exitValuation?: number; sharePrice?: number; exitDate: string; dilution: number; scope?: ShareScope }): string {
  const scope = input.scope ?? "by-exit";
  const exit = input.exitValuation ?? exitForPrice(data.company, input.sharePrice ?? 0, input.dilution);
  const flow = waterfall(data.company, exit, input.dilution);
  const list = strategies(data, on, { exitPrice: flow.commonPrice, exitDate: input.exitDate, scope });
  const rsu = rsuSettlement(data, input.exitDate, flow.commonPrice, scope, on);
  const best = list.reduce((a, b) => (b.net > a.net ? b : a), list[0]!);
  return [
    `Exit ${compactMoney(exit)} on ${input.exitDate}${input.dilution > 0 ? ` after ${Math.round(input.dilution * 100)}% more dilution` : ""}: common ${money(flow.commonPrice, 2)} per share.`,
    `Preferences ${compactMoney(flow.preferenceTotal)}; ${flow.converting.length === 0 ? "no series convert" : `converting: ${flow.converting.join(", ")}`}.`,
    "",
    ...list.map((strategy) =>
      [
        `${strategy.name}${strategy === best ? " (best net)" : ""}: net ${money(strategy.net)} from ${count(strategy.sharesSold)} shares at ${money(strategy.salePrice, 2)} on ${strategy.saleDate}`,
        `  cash now ${money(strategy.cashNow)}; tax now ${money(strategy.taxNow.total)} (${taxLine(strategy.taxNow)}); tax at sale ${money(strategy.taxAtSale.total)} (${taxLine(strategy.taxAtSale)})`,
        ...strategy.notes.map((note) => `  ${note}`),
      ].join("\n"),
    ),
    "",
    `Shares counted: ${SCOPE_NAMES[scope].toLowerCase()}${scope === "by-exit" ? ", assuming the user stays until the exit" : scope === "all" ? ", as if fully accelerated" : ""}. Secondary sales use shares vested today.`,
    ...(rsu.shares > 0 ? [`RSUs settling at the exit: ${count(rsu.shares)} shares, ${money(rsu.gross)} gross, ${money(rsu.tax.total)} tax, ${money(rsu.gross - rsu.tax.total)} net.`] : []),
    "Estimates, not tax advice.",
  ].join("\n");
}

export function describeExercise(data: EquityData, on: string, input: { isoShares?: number; nsoShares?: number }): string {
  const fmv = latestFmv(data.company);
  if (fmv === null) return "Add a 409A valuation on the Equity page first; exercise taxes depend on it.";
  const free = amtFreeIsos(data, on);
  const allocation: Allocation[] = [...allocateIsos(data, on, input.isoShares ?? free)];
  let nso = input.nsoShares ?? 0;
  for (const entry of holdings(data, on)) {
    if (entry.grant.type !== "NSO" || nso <= 0) continue;
    const take = Math.min(nso, entry.vestedOptions);
    allocation.push({ grantId: entry.grant.id, shares: take });
    nso -= take;
  }
  const cost = exerciseCost(data, on, allocation);
  const { tables, exact } = tablesFor(Number(on.slice(0, 4)));
  return [
    `Exercising ${allocation.map((item) => `${count(item.shares)} of ${item.grantId}`).join(", ") || "nothing"} on ${on} at the ${money(fmv.price, 2)} 409A:`,
    `strike ${money(cost.strike)}, spread ${money(cost.bargain)}, extra tax ${money(cost.tax.total)} (${taxLine(cost.tax)}), cash needed ${money(cost.cash)}.`,
    `AMT-free ISO headroom this year: ${count(free)} of ${count(vestedIsoOptions(data, on))} vested, unexercised ISOs.`,
    exact ? `Uses ${tables.year} tax tables.` : `No ${on.slice(0, 4)} tables yet; used ${tables.year}.`,
    "Estimates, not tax advice.",
  ].join("\n");
}

const failure = (error: unknown) => ({ content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }], isError: true });

export function registerAgentTools(bb: BbPluginApi, load: () => Promise<EquityData | null>, now: () => string): void {
  const withData = async (describe: (data: EquityData, on: string) => string) => {
    try {
      const data = await load();
      return data === null ? NOT_SET_UP : describe(data, now());
    } catch (error) {
      return failure(error);
    }
  };

  bb.agents.registerTool({
    name: POSITION_TOOL,
    description: "Read the user's startup equity: grants, vesting, exercised shares, 409A, preferred and secondary prices, vested value, and upcoming deadlines.",
    instructions: `When the user asks about their startup equity, options, RSUs, vesting, or what their shares are worth, call ${POSITION_TOOL} first. Use ${SCENARIO_TOOL} for exit what-ifs and ${TAX_TOOL} for exercise taxes. These tools are read-only; the user edits data on the Equity page or with its assistant.`,
    presentation: { label: { pending: "Reading equity", completed: "Read equity" } },
    parameters: z.object({}),
    execute: () => withData(describePosition),
  });

  bb.agents.registerTool({
    name: SCENARIO_TOOL,
    description: "Run an exit what-if on the user's equity: the preference waterfall to a common share price, then net cash after tax for exercising now and holding, exercising the AMT-free amount now, exercising at the exit, and selling on the secondary market now.",
    presentation: { label: { pending: "Running equity scenario", completed: "Ran equity scenario" } },
    parameters: z.object({
      exitValuation: z.number().positive().max(1e13).optional().describe("Company exit valuation in dollars, e.g. 1500000000"),
      sharePrice: z.number().positive().max(1e6).optional().describe("Common share price at exit, used when exitValuation is not given"),
      exitDate: z.string().refine(isIsoDay).optional().describe("Exit date YYYY-MM-DD; defaults to 18 months from today"),
      dilution: z.number().min(0).max(0.6).default(0).describe("Extra dilution from future rounds before the exit, 0 to 0.6"),
      count: z.enum(["vested", "by-exit", "all"]).default("by-exit").describe("Shares counted: vested today, vested by the exit date if the user stays (default), or everything granted as if fully accelerated"),
    }),
    execute: ({ exitValuation, sharePrice, exitDate, dilution, count: scope }) => {
      if (exitValuation === undefined && sharePrice === undefined) return failure(new Error("Pass exitValuation or sharePrice."));
      return withData((data, on) => describeScenario(data, on, { exitValuation, sharePrice, exitDate: exitDate ?? addMonths(on, 18), dilution, scope }));
    },
  });

  bb.agents.registerTool({
    name: TAX_TOOL,
    description: "Estimate the cash and tax (federal, AMT, state) of exercising the user's vested options today, and how many ISOs they can exercise this year with no AMT.",
    presentation: { label: { pending: "Estimating exercise tax", completed: "Estimated exercise tax" } },
    parameters: z.object({
      isoShares: z.number().int().min(0).max(1e9).optional().describe("ISOs to exercise; defaults to the AMT-free amount"),
      nsoShares: z.number().int().min(0).max(1e9).optional().describe("NSOs to exercise"),
    }),
    execute: (input) => withData((data, on) => describeExercise(data, on, input)),
  });
}
