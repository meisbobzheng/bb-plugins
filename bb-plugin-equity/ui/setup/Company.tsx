import { useEffect, useRef, useState } from "react";
import { compactMoney, count, money, parseAmount } from "../../engine/format";
import { commonFromFullyDiluted, fullyDiluted, latestFmv, type Company, type PricePoint, type Series } from "../../engine/model";
import { estimateKey, fullyDilutedFromValuation } from "../../engine/setup";
import { useSetup } from "./context";
import { Field, FieldInput, FieldShell, StepHeader, StepNav } from "./fields";
import { HELP } from "./help";

type Value = string | number | null;

const text = (value: Value) => (typeof value === "string" ? value : "");
const amount = (value: Value) => (typeof value === "number" ? value : 0);
const upsert = (points: readonly PricePoint[], next: PricePoint, replacing = next.date) =>
  [...points.filter((point) => point.date !== next.date && point.date !== replacing), next].sort((a, b) => a.date.localeCompare(b.date));

const GLOBE = (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
    <circle cx="8" cy="8" r="6" />
    <path d="M2 8h12M8 2c1.8 1.8 2.6 3.8 2.6 6S9.8 12.2 8 14C6.2 12.2 5.4 10.2 5.4 8S6.2 3.8 8 2z" />
  </svg>
);

const CHEVRON = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
  </svg>
);

export function CompanyStep() {
  const { data, update, ask } = useSetup();
  const { company } = data;
  const name = company.name.trim();
  const edit = (mutate: (draft: Company) => void) => void update((draft) => mutate(draft.company));
  const lookUp = () =>
    ask(`Look up public information about ${name}: the latest priced round (series, price per share, close date, post-money valuation), total raised, and any tender or secondary prices. Propose changes with sources.`, { send: true });
  return (
    <div className="ob-view">
      <StepHeader title={`Tell us about ${name || "the company"}`}>These prices drive every number in Equity. Leave anything you don't know blank; press ? for where to find it.</StepHeader>
      <div className="eq-card">
        <div className="eq-card-h">
          <div>
            <h3>Company and valuation</h3>
            <div className="xs faint" style={{ marginTop: 2 }}>
              Public funding news can fill the round for you
            </div>
          </div>
          <button type="button" className="eq-btn gh sm" disabled={name === ""} title={name === "" ? "Enter the company name first" : undefined} onClick={lookUp}>
            {GLOBE}
            Look up public info
          </button>
        </div>
        <div className="ob-form">
          <Field label="Company name" help="name" kind="text" value={company.name} onCommit={(value) => edit((draft) => { draft.name = text(value); })} />
          <Field label="Last round" help="round" kind="text" value={company.preferred.round} placeholder="Series B" onCommit={(value) => edit((draft) => { draft.preferred.round = text(value); })} />
          <Field
            label="Preferred price per share"
            help="preferred"
            kind="money"
            value={company.preferred.price}
            hint={`What ${company.preferred.round || "last round"} investors paid. Not your strike.`}
            onCommit={(value) => edit((draft) => { draft.preferred.price = amount(value); })}
          />
          <Field label="Round date" help="roundDate" kind="date" value={company.preferred.date} onCommit={(value) => edit((draft) => { draft.preferred.date = text(value); })} />
          <Field
            label="Fully diluted shares"
            help="fullyDiluted"
            kind="number"
            value={company.commonShares > 0 ? fullyDiluted(company) : null}
            estimateKey={estimateKey.fullyDiluted}
            hint={<Estimate />}
            onCommit={(value) => edit((draft) => { draft.commonShares = commonFromFullyDiluted(draft, amount(value)); })}
          />
          <Fmv />
        </div>
        <SeriesTable />
      </div>
      <StepNav />
    </div>
  );
}

function Estimate() {
  const { data, update } = useSetup();
  const [valuation, setValuation] = useState("");
  const price = data.company.preferred.price;
  const post = parseAmount(valuation) ?? 0;
  const shares = fullyDilutedFromValuation(post, price);
  const use = () =>
    void update((draft) => {
      draft.company.commonShares = commonFromFullyDiluted(draft.company, shares);
      if (!draft.setup.estimates.includes(estimateKey.fullyDiluted)) draft.setup.estimates.push(estimateKey.fullyDiluted);
    });
  return (
    <div className="ob-est">
      <div>
        <span>Estimate from valuation ÷ price</span>
        {shares > 0 ? (
          <button type="button" className="ob-lk" onClick={use}>
            Use estimate
          </button>
        ) : null}
      </div>
      <div className="ob-in" style={{ margin: "6px 0" }}>
        <span className="pre">$</span>
        <input className="eq-input" aria-label="Post-money valuation" placeholder="Post-money valuation, like 820M" value={valuation} onChange={(event) => setValuation(event.target.value)} />
      </div>
      <div className="mono" style={{ fontFamily: "var(--font-mono)" }}>
        {price <= 0 ? (
          "Enter the preferred price first"
        ) : shares > 0 ? (
          <>
            {compactMoney(post)} post-money ÷ {money(price, 2)} = {count(shares)} <span className="ob-tag def est">Estimate</span>
          </>
        ) : (
          "Enter the post-money valuation"
        )}
      </div>
    </div>
  );
}

function Fmv() {
  const { data, update } = useSetup();
  const [open, setOpen] = useState(false);
  const latest = latestFmv(data.company);
  const older = data.company.fmv.filter((point) => point !== latest).sort((a, b) => b.date.localeCompare(a.date));
  const save = (next: PricePoint, replacing?: string) => void update((draft) => { draft.company.fmv = upsert(draft.company.fmv, next, replacing); });
  const remove = (date: string) => void update((draft) => { draft.company.fmv = draft.company.fmv.filter((point) => point.date !== date); });
  const toggle = open ? "Hide older 409As" : older.length > 0 ? `+ ${older.length} older 409A${older.length === 1 ? "" : "s"}` : "+ Add older 409As";
  return (
    <FieldShell
      label="Latest 409A price and date"
      help="fmv"
      hint={
        <>
          <button type="button" className="ob-lk" aria-expanded={open} onClick={() => setOpen(!open)}>
            {toggle}
          </button>{" "}
          <span className="faint">for exercise-day FMVs</span>
          {open ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              {older.map((point) => (
                <div key={point.date} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <PricePair label={`409A from ${point.date}`} point={point} onCommit={(next) => save(next, point.date)} />
                  <button type="button" className="eq-icon-btn" aria-label={`Remove the ${point.date} 409A`} onClick={() => remove(point.date)}>
                    ×
                  </button>
                </div>
              ))}
              <div style={{ paddingRight: 34 }}>
                <PricePair label="Older 409A" point={null} onCommit={(next) => save(next)} />
              </div>
            </div>
          ) : null}
        </>
      }
    >
      <PricePair label="Latest 409A" point={latest} onCommit={(next) => save(next)} />
    </FieldShell>
  );
}

function PricePair({ label, point, onCommit }: { label: string; point: PricePoint | null; onCommit: (next: PricePoint) => void }) {
  const [price, setPrice] = useState(point?.price ?? null);
  const [date, setDate] = useState(point?.date ?? null);
  useEffect(() => {
    setPrice(point?.price ?? null);
    setDate(point?.date ?? null);
  }, [point?.price, point?.date]);
  const commit = (nextPrice: number | null, nextDate: string | null) => {
    setPrice(nextPrice);
    setDate(nextDate);
    if (nextPrice === null || nextPrice <= 0 || nextDate === null) return;
    onCommit({ price: nextPrice, date: nextDate });
    if (point !== null) return;
    setPrice(null);
    setDate(null);
  };
  return (
    <div className="ob-pair" style={{ flex: 1 }}>
      <FieldInput kind="money" label={`${label} price`} value={price} placeholder="Price" onCommit={(value) => commit(typeof value === "number" ? value : null, date)} />
      <FieldInput kind="date" label={`${label} date`} value={date} onCommit={(value) => commit(price, typeof value === "string" ? value : null)} />
    </div>
  );
}

function SeriesTable() {
  const { data, update } = useSetup();
  const { series } = data.company;
  const [initiallyOpen] = useState(series.length > 0);
  const edit = (id: string, mutate: (draft: Series) => void) =>
    void update((draft) => {
      const target = draft.company.series.find((candidate) => candidate.id === id);
      if (target !== undefined) mutate(target);
    });
  const numeric = (id: string, field: "shares" | "issuePrice" | "multiple") => (input: string) => {
    const value = parseAmount(input.replace(/x\s*$/i, ""));
    if (value === null || value < 0) return false;
    edit(id, (draft) => { draft[field] = field === "shares" ? Math.round(value) : value; });
    return true;
  };
  const rename = (id: string) => (input: string) => {
    const name = input.trim();
    if (name !== "") edit(id, (draft) => { draft.name = name; });
    return name !== "";
  };
  const add = () =>
    void update((draft) => {
      draft.company.series.push({ id: `series-${Date.now().toString(36)}`, name: "", shares: 0, issuePrice: 0, multiple: 1, participating: false });
    });
  const remove = (id: string) => void update((draft) => { draft.company.series = draft.company.series.filter((candidate) => candidate.id !== id); });
  return (
    <details className="ob-cap" open={initiallyOpen}>
      <summary>
        {CHEVRON}
        Optional: preferred series for the waterfall
        <span className="xs faint" style={{ fontWeight: 400 }}>
          Without them, all preferred is treated as one 1x class
        </span>
      </summary>
      <p className="xs faint" style={{ marginTop: 8 }}>
        {HELP.series.text}
      </p>
      {series.length === 0 ? null : (
        <table className="eq-tbl">
          <thead>
            <tr>
              <th>Series</th>
              <th className="r">Shares</th>
              <th className="r">Issue price</th>
              <th className="r">Multiple</th>
              <th className="r">Participating</th>
              <th aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {series.map((row) => {
              const name = row.name || "Series";
              return (
                <tr key={row.id}>
                  <td>
                    <Cell left label="Series name" value={row.name} placeholder="Series A" onCommit={rename(row.id)} />
                  </td>
                  <td className="r">
                    <Cell label={`${name} shares`} value={row.shares > 0 ? count(row.shares) : ""} placeholder="0" onCommit={numeric(row.id, "shares")} />
                  </td>
                  <td className="r">
                    <Cell label={`${name} issue price`} value={row.issuePrice > 0 ? money(row.issuePrice, 2) : ""} placeholder="$0.00" onCommit={numeric(row.id, "issuePrice")} />
                  </td>
                  <td className="r">
                    <Cell label={`${name} multiple`} value={`${row.multiple}x`} onCommit={numeric(row.id, "multiple")} />
                  </td>
                  <td className="r">
                    <button
                      type="button"
                      className={`ob-sw${row.participating ? " on" : ""}`}
                      role="switch"
                      aria-checked={row.participating}
                      aria-label={`${name} participating`}
                      onClick={() => edit(row.id, (draft) => { draft.participating = !draft.participating; })}
                    />
                  </td>
                  <td className="r">
                    <button type="button" className="eq-icon-btn" aria-label={`Remove ${name}`} onClick={() => remove(row.id)}>
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <button type="button" className="eq-link" onClick={add}>
        + Add series
      </button>
    </details>
  );
}

function Cell({ label, value, placeholder, left, onCommit }: { label: string; value: string; placeholder?: string; left?: boolean; onCommit: (input: string) => boolean }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  return (
    <input
      className="ob-cin"
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      style={left ? { textAlign: "left", fontWeight: 500 } : undefined}
      onFocus={() => (focused.current = true)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        focused.current = false;
        if (draft !== value && !onCommit(draft)) setDraft(value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}
