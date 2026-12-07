# bb-plugin-equity

A startup equity planner inside bb: what your options, RSUs and shares are
worth at the preferred, 409A and secondary prices, what an exit pays you after
liquidation preferences and tax, how many ISOs you can exercise before AMT,
when each lot goes long-term, and a glossary for every acronym on the way.

## Use it

**Set up**

- Open **Equity** in the sidebar. Start with **Add my grants**, drop a grant
  agreement or Carta export on **Import a grant document**, or **Explore with
  demo data** first and clear it from the header badge later.
- On **Grants**, add each grant (ISO, NSO, RSU or RSA) with its grant date,
  shares, strike or purchase price and vesting schedule. **Record exercise**
  logs an exercise or early exercise with the FMV that day and an optional
  83(b) date.
- **Company and cap table** holds the last round's preferred price, the 409A
  history, fully diluted common shares and each preferred series with its
  preference multiple and participation. The waterfall and exercise taxes need
  these.
- **Taxes → Your tax profile** sets filing status (single or joint), state
  (California or none), wages, other income and any AMT credit carried forward.

**Explore**

- **Overview**: vested value on the basis picked in the header (preferred,
  409A or the latest secondary quote), how it splits into owned shares,
  options and RSUs, a price history chart, the next vest and what's coming up.
- **Scenarios**: drag the exit valuation, future dilution and exit date. The
  waterfall turns the exit into a common share price, then four strategies are
  compared after tax: exercise everything now and hold, exercise the AMT-free
  amount now, exercise at the exit, or sell on the secondary market today.
  Set your own odds for bust-to-moon outcomes to get an expected value and a
  downside.
- **Taxes**: the exercise planner shows how many ISOs you can exercise this
  year with no AMT and what any amount costs, and lists when every lot
  qualifies for long-term or qualifying-disposition treatment.
- **Timeline**: vests, cliffs, holding-period dates, 83(b) deadlines,
  expirations, the year-end AMT window and what happens if you leave today.
  Deadlines close at hand show on the Timeline tab and as a badge on the
  sidebar entry; nothing is pushed to your phone.
- **Secondary**: log bids, asks, trades, tenders and estimates, or ask the
  assistant to search the web for recent quotes and propose them.
- **Learn**: every term (ISO, NSO, RSU, 409A, AMT, AMTI, 83(b), QSBS, ROFR,
  liquidation preference…) with what it means and why it matters, tied to
  your own numbers where it can be. Any underlined term elsewhere jumps here.

**Ask the assistant**

- **Ask the assistant** opens a chat beside the page, powered by your local
  `claude` CLI. Ask what a term means or whether to exercise, or tell it what
  changed ("I exercised 2,000 ISOs today", "the new 409A is $5.20", "add my
  refresh grant") and it proposes edits you **Apply** or **Dismiss**.
  Attach PDFs, CSVs or images to import grants. It can search the web, for
  example for secondary prices.
- The model (`sonnet` by default), the `claude` path and the timeout are
  plugin settings.

**From any thread**

- `equity_position`, `equity_scenario` and `equity_tax` let agents answer
  questions from your real numbers. They are read-only.

## Data and privacy

Everything stays on this machine. Your data and the chat are stored in the
plugin's storage encrypted with AES-256-GCM, using a key created on first use
in the macOS Keychain (service `bb-plugin-equity`). Without that key the data
can't be read; the page says so instead of overwriting it. The assistant sends
your data to Anthropic through your own `claude` CLI only when you ask it
something.

## Tax model

Federal 2026 brackets, capital gains rates, AMT (26%/28% with the exemption
phasing out at 50 cents per dollar), NIIT, Social Security and Medicare, and
California 2026 brackets, Mental Health Services tax and California AMT, with
sources listed on the Taxes tab. ISO exercises add the spread to AMT income;
qualifying sales get long-term rates and recover the AMT as a credit;
disqualifying sales are ordinary income without payroll tax. QSBS, the
California AMT credit, other states, NYC and capital-loss limits are not
modeled. Estimates, not tax advice.

## Develop

```
npm install
npm run check
bb plugin install .
```
