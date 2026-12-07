---
name: equity
description: Read the user's startup equity (stock options, RSUs, restricted stock, 409A and preferred prices, secondary quotes) and run exit and exercise-tax what-ifs with the equity_position, equity_scenario and equity_tax tools. Use when the user asks what their options or shares are worth, whether to exercise, how much tax an exercise or sale costs, AMT, holding periods, or vesting dates.
---

# Equity

The Equity plugin keeps the user's grants, exercises, cap table, 409A history and
secondary quotes on the Equity page in the bb sidebar, encrypted on this machine.
Agents get read-only tools over the same data.

## Answering questions

1. Call `equity_position` first. It prints the company, the preferred, 409A and
   latest secondary prices, vested value at each, every grant with vested and
   exercised counts, and deadlines coming up.
2. For "what if we exit at X" or "what are my shares worth at $Y", call
   `equity_scenario` with `exitValuation` (dollars) or `sharePrice`, plus an
   optional `exitDate` (YYYY-MM-DD), `dilution` (0 to 0.6) and `count`
   (`vested` today, `by-exit` if they stay until the exit, the default, or `all`
   granted as if fully accelerated). It runs the
   liquidation-preference waterfall, then compares exercising now and holding,
   exercising the AMT-free amount now, exercising at the exit, and selling on the
   secondary market today, with tax for each.
3. For exercise decisions, call `equity_tax` with `isoShares` and/or `nsoShares`.
   Without arguments it reports how many ISOs can be exercised this tax year with
   no AMT, and what that costs.

`equity_position` also reports the unvested value and the full-vest date. Say
which share count a scenario used when you quote it.

Quote the numbers the tools print. Say that they are estimates, not tax advice,
and that taxes use the plugin's bundled federal and California tables.

## Rules

- The tools never change data. To add a grant, record an exercise, update a
  409A or log a quote, the user edits the Equity page or asks its built-in
  assistant, which proposes changes they approve.
- If a tool says the data is demo data, tell the user the numbers are a sample.
- Never paste the user's full position into another service or file unless
  they ask.
