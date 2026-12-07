import { useMemo, useRef, useState } from "react";
import { addMonths } from "../../engine/dates";
import { compactMoney, count, money, monthYear, parseAmount, percent } from "../../engine/format";
import type { Outcome } from "../../engine/model";
import { expected, rsuSettlement, SCOPE_NAMES, strategies, type ShareScope, type Strategy, type StrategyKey } from "../../engine/scenarios";
import { FUTURE_ROUND_STEP_UP, waterfall, type Waterfall } from "../../engine/waterfall";
import { useEquity } from "../context";
import { EmptyCard, Seg, Slider, Stepper, Term, signClass, taxParts } from "../kit";

const HORIZONS = ["6", "18", "36"] as const;
type Horizon = (typeof HORIZONS)[number];

const STEPS = 1000;
const EXIT_MIN = 1e8;
const EXIT_DECADES = 2;

const twoSig = (value: number) => {
  const unit = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / unit) * unit;
};
const exitAt = (position: number) => twoSig(EXIT_MIN * 10 ** ((position / STEPS) * EXIT_DECADES));
const positionOf = (exit: number) => Math.round((Math.log10(exit / EXIT_MIN) / EXIT_DECADES) * STEPS);

const SCOPES: readonly ShareScope[] = ["vested", "by-exit", "all"];
const SCOPE_HINTS: Record<ShareScope, string> = { vested: "What you could leave with today", "by-exit": "If you stay until the exit", all: "As if fully accelerated" };

const SHORT: Record<StrategyKey, string> = { "exercise-now": "Exercise now", "amt-free": "AMT-free", "at-exit": "At exit", secondary: "Secondary" };

export function ScenariosView() {
  const { data } = useEquity();
  if (data.grants.length === 0) {
    return (
      <div className="eq-view">
        <EmptyCard title="No grants yet">Add your option, RSU or stock grants on the Grants tab to compare exit scenarios and exercise strategies.</EmptyCard>
      </div>
    );
  }
  return <Scenarios />;
}

function Scenarios() {
  const { data, on } = useEquity();
  const [exit, setExit] = useState(1.5e9);
  const [dilution, setDilution] = useState(0);
  const [horizon, setHorizon] = useState<Horizon>("18");
  const [scope, setScope] = useState<ShareScope>("by-exit");
  const exitDate = addMonths(on, Number(horizon));
  const ready = data.company.commonShares > 0;
  const flow = useMemo(() => waterfall(data.company, exit, dilution / 100), [data.company, exit, dilution]);
  const list = useMemo(() => (ready ? strategies(data, on, { exitPrice: flow.commonPrice, exitDate, scope }) : []), [ready, data, on, flow.commonPrice, exitDate, scope]);
  return (
    <div className="eq-view">
      <div className="eq-grid2">
        <div className="eq-card">
          <h3>Exit assumptions</h3>
          <Slider label="Exit valuation" min={0} max={STEPS} value={positionOf(exit)} bubble={compactMoney(exit)} ticks={["$100M", "$1B", "$10B"]} onChange={(position) => setExit(exitAt(position))} />
          <Slider label="Future dilution" min={0} max={40} value={dilution} bubble={`${dilution}%`} ticks={["0%", "20%", "40%"]} onChange={setDilution} aside={<Term id="dilution">What is dilution?</Term>} />
          <div className="eq-field">
            <div className="eq-f-l">Exit date</div>
            <Seg small label="Exit date" value={horizon} options={HORIZONS.map((id) => ({ id, label: monthYear(addMonths(on, Number(id))) }))} onChange={setHorizon} />
          </div>
          <div className="eq-field">
            <div className="eq-f-l">
              <span>Shares counted</span>
              <span className="faint">{SCOPE_HINTS[scope]}</span>
            </div>
            <Seg small label="Shares counted" value={scope} options={SCOPES.map((id) => ({ id, label: SCOPE_NAMES[id] }))} onChange={setScope} />
          </div>
        </div>
        {ready ? (
          <PriceCard flow={flow} dilution={dilution} />
        ) : (
          <EmptyCard title="Add your cap table" action="Open Grants">
            The <Term id="waterfall">waterfall</Term> needs common shares and preferred series to price common at exit. Fill in the Company card on the Grants tab.
          </EmptyCard>
        )}
      </div>
      {list.length === 0 ? null : (
        <>
          <Strategies list={list} price={flow.commonPrice} exitDate={exitDate} scope={scope} />
          <ExpectedCard keys={list.map((item) => item.key)} exitDate={exitDate} dilution={dilution} scope={scope} />
        </>
      )}
    </div>
  );
}

function PriceCard({ flow, dilution }: { flow: Waterfall; dilution: number }) {
  const { data, fmv } = useEquity();
  const preferred = data.company.preferred.price;
  const price = flow.commonPrice;
  const sum = (pick: (payout: Waterfall["payouts"][number]) => number) => flow.payouts.reduce((total, payout) => total + pick(payout), 0);
  const parts = [
    { label: "Preferences paid", value: flow.preferencesPaid, color: "var(--eq-amb)" },
    { label: "Converted preferred", value: sum((payout) => (payout.converts ? payout.total : 0)), color: "var(--eq-ac)" },
    ...(data.company.series.some((series) => series.participating)
      ? [{ label: "Participating preferred", value: sum((payout) => (payout.series.participating ? payout.total - payout.preference : 0)), color: "var(--eq-pink)" }]
      : []),
    { label: "Common", value: flow.commonTotal, color: "var(--eq-up-fill)" },
  ];
  const share = (value: number) => (flow.exit > 0 ? value / flow.exit : 0);
  const future = flow.payouts.find((payout) => payout.series.id === "future")?.series;
  const converting = flow.converting.length > 0 ? flow.converting.join(", ") : flow.payouts.length > 0 ? "none, every series takes its preference" : "no preferred on the cap table";
  return (
    <div className="eq-card">
      <div className="eq-lbl">Common price per share</div>
      <div className={`eq-big${price <= 0 ? " dn" : ""}`}>{money(price, 2)}</div>
      <div style={{ fontSize: 12.5, fontWeight: 500 }}>
        {preferred > 0 ? (
          <>
            <span className={signClass((price / preferred - 1) * 1e3)}>{percent(price / preferred - 1)}</span> <span className="faint">vs {money(preferred, 2)} preferred</span>
          </>
        ) : null}
        {fmv !== null && fmv.price > 0 ? <span className="faint"> · {percent(price / fmv.price - 1, 0)} vs 409A</span> : null}
      </div>
      <div className="muted small" style={{ marginTop: 10 }}>
        <Term id="liquidation-preference">Preferences</Term>: <b className="strong">{compactMoney(flow.preferenceTotal)}</b> · Converting: {converting}
      </div>
      {future === undefined ? null : (
        <div className="faint xs" style={{ marginTop: 4 }}>
          Assumes a future round adding {dilution}% <Term id="dilution">dilution</Term> at {money(future.issuePrice, 2)}, {FUTURE_ROUND_STEP_UP}× today&apos;s preferred price.
        </div>
      )}
      <div className="eq-wf" role="img" aria-label="Exit waterfall">
        {parts.map((part) => (
          <i key={part.label} style={{ width: `${(share(part.value) * 100).toFixed(2)}%`, background: part.color }} />
        ))}
      </div>
      <div className="eq-wf-l">
        {parts.map((part) => (
          <div key={part.label}>
            <i style={{ background: part.color }} />
            {part.label}
            <b>{compactMoney(part.value)}</b>
            <em>{Math.round(share(part.value) * 100)}%</em>
          </div>
        ))}
      </div>
      <div className="faint xs" style={{ marginTop: 6 }}>
        How the <Term id="waterfall">waterfall</Term> splits a {compactMoney(flow.exit)} exit.
      </div>
    </div>
  );
}

function Strategies({ list, price, exitDate, scope }: { list: readonly Strategy[]; price: number; exitDate: string; scope: ShareScope }) {
  const { data, on } = useEquity();
  const best = list.reduce((top, item) => (item.net > top.net ? item : top));
  const cover = list.find((item) => item.key === "exercise-now") ?? best;
  const stateLabel = data.profile.state === "CA" ? "CA" : "State";
  const rsu = data.grants.some((grant) => grant.type === "RSU") ? rsuSettlement(data, exitDate, price, scope, on) : null;
  return (
    <>
      <div className="eq-sec-h">
        <h3>Strategy comparison</h3>
        <span className="muted small">
          {count(cover.sharesSold)} {scope === "vested" ? "vested" : scope === "by-exit" ? "vested-by-exit" : "granted"} shares · gross {compactMoney(cover.gross)} · strike {money(cover.strikeNow + cover.strikeAtSale)}
        </span>
      </div>
      <div className="eq-strats">
        {list.map((item) => {
          const top = item === best;
          const rows: [string, number, string | null][] = [
            ["Cash needed now", item.cashNow, null],
            ["Tax now", item.taxNow.total, taxParts(item.taxNow, stateLabel)],
            ["Tax at sale", item.taxAtSale.total, taxParts(item.taxAtSale, stateLabel)],
          ];
          return (
            <div key={item.key} className={`eq-strat${top ? " best" : ""}`}>
              {top ? <span className="pill">Best net</span> : null}
              <div className="n">{item.name}</div>
              <div className="k">Net in pocket</div>
              <div className={`v ${item.net < 0 ? "dn" : top ? "up" : ""}`}>{money(item.net)}</div>
              <div className="df">{top ? `Highest of ${list.length} strategies` : `${money(item.net - best.net)} vs best`}</div>
              <div className="rows">
                {rows.map(([label, value, detail]) => (
                  <div key={label} className="rw">
                    <div>
                      <span>{label}</span>
                      <b>{money(value)}</b>
                    </div>
                    {detail === null ? null : <small>{detail}</small>}
                  </div>
                ))}
              </div>
              <p className="note">{item.notes.length > 0 ? item.notes.join(". ") : `Sold ${monthYear(item.saleDate)} at ${money(item.salePrice, 2)} per share`}</p>
            </div>
          );
        })}
      </div>
      <p className="faint xs" style={{ padding: "0 4px" }}>
        Covers {scope === "vested" ? "options and shares vested today" : scope === "by-exit" ? `options and shares vested by ${monthYear(exitDate)}, assuming you stay` : "every granted option and share, as if vesting fully accelerated at the exit"}. Tax now is mostly <Term id="amt">AMT</Term> on the ISO spread; ISO shares sold before they are <Term id="qualifying">qualifying</Term> are a <Term id="disqualifying">disqualifying</Term> disposition.
        {rsu === null ? " RSUs settle separately." : ` RSUs settle separately: ${count(rsu.shares)} shares, ${money(rsu.gross)} gross, ${money(rsu.tax.total)} est. tax, ${money(rsu.gross - rsu.tax.total)} net.`}
      </p>
    </>
  );
}

function ExpectedCard({ keys, exitDate, dilution, scope }: { keys: readonly StrategyKey[]; exitDate: string; dilution: number; scope: ShareScope }) {
  const { data, on, save } = useEquity();
  const [picked, setPicked] = useState<StrategyKey>("exercise-now");
  const key = keys.includes(picked) ? picked : (keys[0] ?? picked);
  const result = useMemo(() => expected(data, on, { key, exitDate, dilution: dilution / 100, scope }), [data, on, key, exitDate, dilution, scope]);
  const update = (index: number, patch: Partial<Outcome>) => void save({ ...data, outcomes: data.outcomes.map((outcome, at) => (at === index ? { ...outcome, ...patch } : outcome)) });
  const worst = result.rows.reduce<(typeof result.rows)[number] | null>((low, row) => (low === null || row.net < low.net ? row : low), null);
  const total = result.probabilityTotal;
  return (
    <div className="eq-card">
      <div className="eq-card-h">
        <div>
          <h3>Probability-weighted outcome</h3>
          <div className="muted small" style={{ marginTop: 2 }}>
            Set your own odds. Prices follow the dilution slider; click an exit to change it.
          </div>
        </div>
        <Seg small label="Strategy to weight" value={key} options={keys.map((id) => ({ id, label: SHORT[id] }))} onChange={setPicked} />
      </div>
      <div className="eq-scroll-x">
        <table className="eq-tbl">
          <thead>
            <tr>
              <th>Outcome</th>
              <th className="r">Exit</th>
              <th>Probability</th>
              <th className="r">Price / sh</th>
              <th className="r">Net</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row, index) => (
              <tr key={row.id}>
                <td>
                  <div style={{ fontWeight: 500 }}>{row.label}</div>
                  <div className="eq-pbar">
                    <i style={{ width: `${Math.min(100, row.probability)}%` }} />
                  </div>
                </td>
                <td className="r">
                  <ExitCell value={row.exit} label={row.label} onChange={(exit) => update(index, { exit })} />
                </td>
                <td>
                  <Stepper value={row.probability} label={`${row.label} probability`} onChange={(probability) => probability !== row.probability && update(index, { probability })} />
                </td>
                <td className="r">{money(row.price, 2)}</td>
                <td className={`r ${signClass(row.net)}`} style={{ fontWeight: 600 }}>
                  {money(row.net)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="eq-sum3">
        <div>
          <div className="eq-lbl">Expected value</div>
          <div className={`eq-mid ${signClass(result.value)}`}>{money(result.value)}</div>
        </div>
        <div>
          <div className="eq-lbl">Downside{worst === null ? "" : ` (${worst.label})`}</div>
          <div className={`eq-mid ${signClass(result.downside)}`}>{money(result.downside)}</div>
        </div>
        <div>
          <div className="eq-lbl">Probabilities</div>
          <div className="eq-mid">
            <span className={total === 100 ? "" : "amb"}>{total}%</span>
            <span className="faint xs" style={{ fontWeight: 500, marginLeft: 6 }}>
              {total === 100 ? "balanced" : "normalized"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ExitCell({ value, label, onChange }: { value: number; label: string; onChange: (exit: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const text = compactMoney(value);
  if (draft === null) {
    return (
      <button type="button" className="eq-link" style={{ marginTop: 0 }} aria-label={`Edit ${label} exit value`} onClick={() => setDraft(text)}>
        {text}
      </button>
    );
  }
  const parsed = parseAmount(draft);
  const commit = () => {
    if (!cancelled.current && draft !== text && parsed !== null && parsed > 0) onChange(parsed);
    cancelled.current = false;
    setDraft(null);
  };
  return (
    <input
      className="eq-input"
      autoFocus
      aria-label={`${label} exit value`}
      aria-invalid={parsed === null || parsed <= 0}
      value={draft}
      style={{ width: 96, textAlign: "right", padding: "5px 8px" }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelled.current = true;
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
    />
  );
}
