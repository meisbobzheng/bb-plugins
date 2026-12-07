# bb-plugin-equity

A startup equity planner inside bb: what your options, RSUs and shares are
worth at the preferred, 409A and secondary prices, what an exit pays you after
liquidation preferences and tax, how many ISOs you can exercise before AMT,
when each lot goes long-term, and a glossary for every acronym on the way.

## Use it

**Set up**

- Open **Equity** in the sidebar. A guided setup walks through Start,
  Company, Grants, Exercises, Taxes and Review, saving as you go. Leave with
  **Exit setup** and come back from **Finish setup** in the header.
- **Import from Carta or documents**: drop Carta screenshots, grant
  agreements and option notices, Form 3921s, 83(b) letters, or CSV and XLSX
  exports. Your local `claude` reads them and the review table shows every
  value with its confidence and the exact text it came from. Edit or untick
  anything, then accept.
- Every field has a **?** that says where to find it (which Carta page, which
  line of the notice) and can ask the assistant instead. Unknowns can take a
  default (vesting start = grant date, 4 years with a 1-year cliff, 10-year
  expiration, 90-day window, fully diluted shares from valuation ÷ price);
  defaults carry an amber tag until you confirm them.
- The **Setup assistant** beside each step shows the plugin's own checks at
  once (a stale 409A, an ISO strike below the 409A, the $100K ISO limit, a
  missing 83(b), an exercise FMV that doesn't match the 409A). **Review with
  assistant** asks your local `claude` to go deeper, and it can look up the
  company's last round and tender prices on the web, or interview you from
  scratch.
- **Review** shows how complete setup is, the estimates left to confirm and a
  preview of your Overview. Setup can finish once there's a company name, a
  409A and one grant.
- Later edits live on **Grants** (grants, exercises, cap table) and
  **Taxes → Your tax profile**.

**Explore**

- **Overview**: vested value on the basis picked in the header (preferred,
  409A or the latest secondary quote) with the unvested amount beside it, how
  it splits into owned shares, options and RSUs, a vesting-schedule chart of
  vested and still-to-vest value up to full vest, a price history chart, the
  next vest and what's coming up.
- **Scenarios**: drag the exit valuation, future dilution and exit date. The
  waterfall turns the exit into a common share price, then four strategies are
  compared after tax, counting shares vested today, vested by the exit (if you
  stay) or everything granted (as if fully accelerated): exercise everything now and hold, exercise the AMT-free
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
