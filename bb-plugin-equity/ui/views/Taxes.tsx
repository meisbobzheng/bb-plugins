import { useId, useMemo, useState } from "react";
import { addMonths, daysBetween, yearOf } from "../../engine/dates";
import { compactMoney, count, money, parseAmount, shortDate } from "../../engine/format";
import type { EquityData, Grant, Profile } from "../../engine/model";
import { allocateIsos, amtFreeIsos, exerciseCost, qualifyingDate, vestedIsoOptions, type Allocation, type ExerciseCost } from "../../engine/scenarios";
import { tablesFor } from "../../engine/tables";
import { amtOwed } from "../../engine/tax";
import { holding } from "../../engine/vesting";
import { Grid, makeFrame, niceStep, smoothPath } from "../charts";
import { useEquity } from "../context";
import { Seg, Slider, Term, TypeBadge, useWidth } from "../kit";

const CHART_HEIGHT = 170;
const SAMPLES = 40;

const isoCost = (data: EquityData, on: string, shares: number) => exerciseCost(data, on, allocateIsos(data, on, shares));

const shareTick = (shares: number) => (shares >= 1000 ? `${Number((shares / 1000).toFixed(1))}K` : String(shares));

export function TaxesView() {
  return (
    <div className="eq-view">
      <Planner />
      <HoldingCard />
      <ProfileCard />
      <Sources />
    </div>
  );
}

function Planner() {
  const { data, on } = useEquity();
  const max = useMemo(() => vestedIsoOptions(data, on), [data, on]);
  const free = useMemo(() => amtFreeIsos(data, on), [data, on]);
  return max > 0 ? <IsoPlanner key={free} max={max} free={free} /> : <NsoPlanner />;
}

function Tiles({ cost }: { cost: ExerciseCost }) {
  const { data } = useEquity();
  const tiles = [
    { label: "Strike", value: cost.strike },
    { label: "Federal", value: cost.tax.federal },
    { label: "AMT", value: cost.tax.amt, hl: true },
    { label: data.profile.state === "CA" ? "California" : "State", value: cost.tax.state + cost.tax.stateAmt },
    { label: "Total tax", value: cost.tax.total },
    { label: "Cash needed", value: cost.cash },
  ];
  return (
    <div className="eq-tx-b">
      {tiles.map((tile) => (
        <div key={tile.label} className={tile.hl ? "hl" : ""}>
          <div className="eq-lbl">{tile.label}</div>
          <div className={`v${tile.hl && tile.value >= 1 ? " dn" : ""}`}>{money(tile.value)}</div>
        </div>
      ))}
    </div>
  );
}

function IsoPlanner({ max, free }: { max: number; free: number }) {
  const { data, on, fmv } = useEquity();
  const year = yearOf(on);
  const daysLeft = daysBetween(on, `${year}-12-31`);
  const [picked, setShares] = useState(free);
  const shares = Math.min(picked, max);
  const cost = useMemo(() => isoCost(data, on, shares), [data, on, shares]);
  const basis = useMemo(() => isoCost(data, on, free > 0 ? free : max), [data, on, free, max]);
  const curve = useMemo(() => Array.from({ length: SAMPLES + 1 }, (_, i) => Math.round((max * i) / SAMPLES)).map((n) => [n, amtOwed(isoCost(data, on, n).tax)] as const), [data, on, max]);
  const spread = basis.shares > 0 ? basis.bargain / basis.shares : 0;
  const years = free > 0 ? Math.ceil(max / free) : 0;
  return (
    <div className="eq-card">
      <div className="eq-lbl">Exercise planner · {year} tax year</div>
      <h2 className="eq-headline">
        {free === 0 ? (
          <>
            Any ISO exercise this year adds <Term id="amt">AMT</Term> at your current income
          </>
        ) : (
          <>
            You can exercise {free === max ? "all" : "up to"} <em>{count(free)} ISOs</em> before Dec 31 with $0 <Term id="amt">AMT</Term>
          </>
        )}
      </h2>
      <div className="muted small">
        {daysLeft === 0 ? "Last day of the year" : `${count(daysLeft)} days left`} · {money(basis.strike)} in strike for {count(basis.shares)} ISOs ·{" "}
        {fmv === null ? (
          "add a 409A price on the Grants tab to see the spread"
        ) : (
          <>
            spread {money(spread, 2)} per share at the {money(fmv.price, 2)} <Term id="409a">409A</Term>
          </>
        )}
      </div>
      <Slider label="ISOs to exercise this year" min={0} max={max} step={max >= 1000 ? 100 : 1} value={shares} bubble={`${count(shares)} ISOs`} aside={`${count(max)} vested ISOs unexercised`} onChange={setShares} />
      <Tiles cost={cost} />
      <AmtChart curve={curve} max={max} free={free} shares={shares} owed={amtOwed(cost.tax)} />
      <p className="faint xs" style={{ marginTop: 8 }}>
        The ISO spread counts toward <Term id="amti">AMTI</Term>; AMT starts once it outgrows your <Term id="amt-exemption">AMT exemption</Term>. AMT you pay comes back in later years as an <Term id="amt-credit">AMT credit</Term>.
      </p>
      {years > 1 ? (
        <p className="muted xs" style={{ marginTop: 6 }}>
          <b className="strong">Multi-year plan:</b> at {count(free)} a year, your {count(max)} vested ISOs take about {years} tax years to exercise AMT-free, assuming flat income and 409A. A rising 409A shrinks the AMT-free amount each year.
        </p>
      ) : null}
    </div>
  );
}

function AmtChart({ curve, max, free, shares, owed }: { curve: readonly (readonly [number, number])[]; max: number; free: number; shares: number; owed: number }) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const gradient = useId().replace(/:/g, "");
  const width = Math.max(300, measured);
  const top = Math.max(1000, ...curve.map(([, value]) => value)) * 1.15;
  const step = niceStep(top, 3);
  const yMax = Math.ceil(top / step) * step;
  const frame = makeFrame(width, CHART_HEIGHT, 0, max, yMax, { l: 4, r: 52, t: 18, b: 24 });
  const base = frame.y(0);
  const line = smoothPath(curve.map(([n, value]) => [frame.x(n), frame.y(value)] as const));
  const xStep = Math.max(1, niceStep(max, 4));
  const xTicks = Array.from({ length: Math.floor(max / xStep) + 1 }, (_, i) => i * xStep);
  const ax = frame.x(free);
  const cx = frame.x(shares);
  const cy = frame.y(owed);
  const anchor = (x: number, room: number) => (x > width - room ? "end" : x < 40 ? "start" : "middle");
  return (
    <div className="eq-chart" ref={ref} style={{ height: CHART_HEIGHT, marginTop: 10 }}>
      {measured === 0 ? null : (
        <svg width={width} height={CHART_HEIGHT} role="img" aria-label="AMT owed by ISOs exercised">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f87171" stopOpacity={0.22} />
              <stop offset="1" stopColor="#f87171" stopOpacity={0} />
            </linearGradient>
          </defs>
          <Grid frame={frame} max={yMax} step={step} format={compactMoney} />
          {xTicks.map((n) => (
            <text key={n} x={frame.x(n)} y={CHART_HEIGHT - 6} textAnchor={n === 0 ? "start" : "middle"}>
              {shareTick(n)}
            </text>
          ))}
          {free > 0 ? (
            <g>
              <rect x={frame.pad.l} y={frame.pad.t} width={Math.max(0, ax - frame.pad.l)} height={base - frame.pad.t} fill="#22c55e" fillOpacity={0.07} rx={6} />
              <text x={frame.pad.l + 8} y={frame.pad.t + 14} style={{ fill: "var(--eq-up)", fontWeight: 600 }}>
                AMT-free
              </text>
            </g>
          ) : null}
          <path d={`${line}L${frame.x(max)},${base}L${frame.x(0)},${base}Z`} fill={`url(#${gradient})`} />
          <path d={line} fill="none" stroke="#f87171" strokeWidth={2.2} strokeLinejoin="round" />
          {free > 0 && free < max ? (
            <g>
              <line x1={ax} x2={ax} y1={frame.pad.t - 6} y2={base} stroke="var(--eq-up)" strokeDasharray="3 3" />
              <text x={ax > width - 150 ? ax - 6 : ax + 6} y={frame.pad.t - 2} textAnchor={ax > width - 150 ? "end" : "start"} style={{ fill: "var(--eq-up)" }}>
                Crossover {count(free)}
              </text>
            </g>
          ) : null}
          <line x1={cx} x2={cx} y1={cy} y2={base} stroke="currentColor" strokeOpacity={0.3} />
          <circle cx={cx} cy={cy} r={5} fill="var(--eq-tx)" stroke={owed >= 1 ? "#f87171" : "#22c55e"} strokeWidth={2.5} />
          <text x={cx} y={cy - 11} textAnchor={anchor(cx, 140)} style={{ fill: "var(--eq-tx)", fontWeight: 600 }}>
            {owed >= 1 ? `AMT ${money(owed)}` : "$0 AMT"}
          </text>
        </svg>
      )}
    </div>
  );
}

function NsoPlanner() {
  const { data, on } = useEquity();
  const year = yearOf(on);
  const vested = useMemo(() => data.grants.filter((grant) => grant.type === "NSO").map((grant) => ({ grantId: grant.id, available: holding(grant, on).vestedOptions })).filter((item) => item.available > 0), [data, on]);
  const max = vested.reduce((sum, item) => sum + item.available, 0);
  const [shares, setShares] = useState(max);
  const n = Math.min(shares, max);
  const cost = useMemo(() => {
    let remaining = n;
    const allocation: Allocation[] = vested.map((item) => {
      const take = Math.min(item.available, remaining);
      remaining -= take;
      return { grantId: item.grantId, shares: take };
    });
    return exerciseCost(data, on, allocation);
  }, [data, on, vested, n]);
  if (max === 0) {
    return (
      <div className="eq-card">
        <div className="eq-lbl">Exercise planner · {year} tax year</div>
        <h2 className="eq-headline">Nothing to plan this year</h2>
        <div className="muted small">You have no vested, unexercised options, so there is no exercise tax or <Term id="amt">AMT</Term> to plan for in {year}.</div>
      </div>
    );
  }
  return (
    <div className="eq-card">
      <div className="eq-lbl">Exercise planner · {year} tax year</div>
      <h2 className="eq-headline">
        Exercising <em>{count(n)} NSOs</em> costs {money(cost.cash)} with tax
      </h2>
      <div className="muted small">No vested ISOs to plan for AMT. The NSO spread of {money(cost.bargain)} is taxed as wages in the year you exercise.</div>
      <Slider label="NSOs to exercise this year" min={0} max={max} step={max >= 1000 ? 100 : 1} value={n} bubble={`${count(n)} NSOs`} aside={`${count(max)} vested NSOs unexercised`} onChange={setShares} />
      <Tiles cost={cost} />
    </div>
  );
}

interface HoldRow {
  key: string;
  grant: Grant;
  what: string;
  sub: string;
  shares: number;
  fmv: number | null;
  date: string;
}

function HoldingCard() {
  const { data, on, fmv } = useEquity();
  const rows = useMemo(() => {
    const out: HoldRow[] = [];
    const dateFor = (grant: Grant, exerciseDate: string) => (grant.type === "ISO" ? qualifyingDate({ grantDate: grant.grantDate, exerciseDate }) : addMonths(exerciseDate, 12));
    for (const grant of data.grants) {
      for (const lot of grant.lots) {
        out.push({ key: lot.id, grant, what: `Exercised ${shortDate(lot.date)}`, sub: lot.election83b === null ? "Exercised lot" : "Early exercise · 83(b)", shares: lot.shares, fmv: lot.fmv, date: dateFor(grant, lot.date) });
      }
      const options = holding(grant, on).vestedOptions;
      if (options > 0) out.push({ key: `${grant.id}-today`, grant, what: "If exercised today", sub: `${count(options)} vested options`, shares: options, fmv: fmv?.price ?? null, date: dateFor(grant, on) });
    }
    return out;
  }, [data.grants, on, fmv]);
  return (
    <div className="eq-card">
      <h3>When you sell</h3>
      <div className="eq-rules">
        <div>
          <b>ISO qualifying disposition</b>
          Hold 2 years from grant and 1 year from exercise and the sale is <Term id="qualifying">qualifying</Term>: the whole gain is taxed as <Term id="ltcg">LTCG</Term>. Sell sooner and it is <Term id="disqualifying">disqualifying</Term>.
        </div>
        <div>
          <b>NSO, RSU and RSA shares</b>
          Hold 1 year from exercise or settlement for <Term id="ltcg">LTCG</Term> rates. The spread at exercise is ordinary income; large gains may also owe <Term id="niit">NIIT</Term>.
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="muted small">No exercised shares or vested options yet.</div>
      ) : (
        <div className="eq-scroll-x">
          <table className="eq-tbl">
            <thead>
              <tr>
                <th>Grant</th>
                <th>Lot</th>
                <th className="r">Shares</th>
                <th className="r">FMV at exercise</th>
                <th className="r">Qualifies / long-term</th>
                <th className="r">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const days = daysBetween(on, row.date);
                return (
                  <tr key={row.key}>
                    <td>
                      <span className="eq-gid">{row.grant.id}</span>
                      <TypeBadge type={row.grant.type} />
                    </td>
                    <td>
                      {row.what}
                      <div className="sub">{row.sub}</div>
                    </td>
                    <td className="r">{count(row.shares)}</td>
                    <td className="r">{row.fmv === null ? "—" : money(row.fmv, 2)}</td>
                    <td className="r">{shortDate(row.date)}</td>
                    <td className="r">
                      {days <= 0 ? <span className="eq-st ok">{row.grant.type === "ISO" ? "Qualifies" : "Long-term"}</span> : <span className="eq-st wait">In {count(days)} days</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AmountField({ label, value, onCommit }: { label: string; value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = draft === null ? value : parseAmount(draft);
  return (
    <label className="eq-field" style={{ marginTop: 0 }}>
      <span className="eq-f-l">{label}</span>
      <input
        className="eq-input"
        inputMode="decimal"
        value={draft ?? money(value)}
        aria-invalid={parsed === null || parsed < 0}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (parsed === null || parsed < 0) return;
          if (parsed !== value) onCommit(parsed);
          setDraft(null);
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
    </label>
  );
}

function ProfileCard() {
  const { data, on, save } = useEquity();
  const profile = data.profile;
  const year = yearOf(on);
  const { tables, exact } = tablesFor(year);
  const update = (patch: Partial<Profile>) => void save({ ...data, profile: { ...profile, ...patch } });
  return (
    <div className="eq-card">
      <div className="eq-card-h">
        <h3>Your tax profile</h3>
        <span className={`small ${exact ? "faint" : "amb"}`}>{exact ? `Uses ${year} tables` : `No ${year} tables yet; estimates use ${tables.year}`}</span>
      </div>
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
        <div>
          <div className="eq-f-l">Filing status</div>
          <Seg small label="Filing status" value={profile.filing} options={[{ id: "single", label: "Single" }, { id: "joint", label: "Married filing jointly" }]} onChange={(filing) => update({ filing })} />
        </div>
        <div>
          <div className="eq-f-l">State</div>
          <Seg small label="State" value={profile.state} options={[{ id: "CA", label: "California" }, { id: "none", label: "No state income tax" }]} onChange={(state) => update({ state })} />
        </div>
      </div>
      <div className="eq-form" style={{ marginTop: 16 }}>
        <AmountField label="Wages" value={profile.wages} onCommit={(wages) => update({ wages })} />
        <AmountField label="Other income" value={profile.otherIncome} onCommit={(otherIncome) => update({ otherIncome })} />
        <AmountField label="Prior AMT credit carryforward" value={profile.amtCredit} onCommit={(amtCredit) => update({ amtCredit })} />
      </div>
    </div>
  );
}

function Sources() {
  const { on } = useEquity();
  const { tables } = tablesFor(yearOf(on));
  return (
    <footer className="xs faint" style={{ display: "grid", gap: 4, padding: "0 4px" }}>
      <div className="strong">Sources</div>
      {tables.sources.map((source) => (
        <div key={source.topic}>
          {source.topic}:{" "}
          <a href={source.url} target="_blank" rel="noreferrer" style={{ color: "var(--eq-ac)" }}>
            {source.citation}
          </a>
        </div>
      ))}
      <div style={{ marginTop: 4 }}>Estimates, not tax advice. California AMT credit carryforward and the CA exemption credit are not modeled.</div>
    </footer>
  );
}
