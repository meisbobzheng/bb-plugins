import { useMemo, useState } from "react";
import { addMonths, daysBetween } from "../../engine/dates";
import { count, money, monthDay, monthYear, percent, relativeDays, shortDate } from "../../engine/format";
import type { Mark } from "../../engine/model";
import { timeline } from "../../engine/timeline";
import { fullVestDate, holdingValue, holdings, valueParts, vestedValue, vestingCurve, type VestPoint } from "../../engine/vesting";
import { PriceChart, VestingChart } from "../charts";
import { useEquity } from "../context";
import { Dot, EmptyCard, KIND_STYLE, Seg, Stat, Term, TypeBadge, signClass } from "../kit";

type Range = "1Y" | "2Y" | "All";

export function VestBar({ owned, vested, shares }: { owned: number; vested: number; shares: number }) {
  const width = (value: number) => `${shares > 0 ? (Math.max(0, value) / shares) * 100 : 0}%`;
  return (
    <div className="eq-bar" aria-label={`${count(vested)} of ${count(shares)} vested`}>
      <i style={{ width: width(Math.min(owned, vested)), background: "var(--eq-up-fill)" }} />
      <i style={{ width: width(vested - Math.min(owned, vested)), background: "color-mix(in oklch, var(--eq-up-fill) 45%, transparent)" }} />
    </div>
  );
}

function Readout({ mark, fallback, preferred, fmvAt }: { mark: Mark | null; fallback: Mark | null; preferred: number; fmvAt: (date: string) => number | null }) {
  const shown = mark ?? fallback;
  if (shown === null) return <div className="eq-readout" />;
  const fmv = fmvAt(shown.date);
  return (
    <div className="eq-readout">
      <span className="faint">{shortDate(shown.date)}</span>
      <span>
        <i style={{ background: "#22c55e" }} />
        {shown.source} {shown.kind} <b>{money(shown.price, 2)}</b>
      </span>
      {fmv === null ? null : (
        <span>
          <i style={{ background: "var(--eq-ac)" }} />
          409A <b>{money(fmv, 2)}</b>
        </span>
      )}
      {preferred > 0 ? <span className="faint">{percent(shown.price / preferred - 1)} vs preferred</span> : null}
    </div>
  );
}

function VestingCard() {
  const { data, on, basisPrice } = useEquity();
  const [hover, setHover] = useState<VestPoint | null>(null);
  const curve = useMemo(() => vestingCurve(data, basisPrice, on), [data, basisPrice, on]);
  const unvested = curve.total - curve.vestedNow;
  const end = fullVestDate(data);
  const gain = (months: number) => vestedValue(data, basisPrice, addMonths(on, months)) - curve.vestedNow;
  const shown = hover ?? { date: on, vested: curve.vestedNow };
  const milestones = [
    { label: "Vesting in the next 6 months", value: gain(6), sub: `by ${monthYear(addMonths(on, 6))}` },
    { label: "Vesting in the next 12 months", value: gain(12), sub: `by ${monthYear(addMonths(on, 12))}` },
    { label: "Unvested today", value: unvested, sub: end > on ? `fully vested ${shortDate(end)}` : "nothing left to vest" },
  ];
  if (data.grants.length === 0 || basisPrice <= 0) return null;
  return (
    <div className="eq-card">
      <div className="eq-card-h">
        <div>
          <h3>Vesting schedule</h3>
          <div className="small muted" style={{ marginTop: 2 }}>
            What you've earned so far, and what's still to <Term id="vesting">vest</Term>, at {money(basisPrice, 2)} per share.
          </div>
        </div>
      </div>
      <div className="eq-readout" style={{ marginTop: 0 }}>
        <span className="faint">{shown.date === on ? "Today" : shortDate(shown.date)}</span>
        <span>
          <i style={{ background: "#22c55e" }} />
          Vested <b>{money(shown.vested)}</b>
        </span>
        <span>
          <i style={{ background: "var(--eq-ac)" }} />
          Still to vest <b>{money(Math.max(0, curve.total - shown.vested))}</b>
        </span>
        <span className="faint">{curve.total > 0 ? `${Math.round((shown.vested / curve.total) * 100)}% of ${money(curve.total)}` : ""}</span>
      </div>
      <VestingChart points={curve.points} from={curve.from} to={curve.to} on={on} total={curve.total} height={200} onHover={setHover} />
      <div className="eq-legend">
        <span>
          <i className="eq-sw" style={{ background: "#22c55e" }} />
          Vested value
        </span>
        <span>
          <i className="eq-sw" style={{ background: "repeating-linear-gradient(90deg, var(--eq-ac) 0 3px, transparent 3px 6px)", height: 8 }} />
          Unvested
        </span>
      </div>
      <div className="eq-comp">
        {milestones.map((item) => (
          <div key={item.label}>
            <div className="eq-lbl">{item.label}</div>
            <div className="v">{item.value > 0.5 ? `+${money(item.value)}` : money(0)}</div>
            <div className="s">{item.sub}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function OverviewView() {
  const { data, on, basis, basisPrice, fmv, mark, goTo } = useEquity();
  const [range, setRange] = useState<Range>("2Y");
  const [hover, setHover] = useState<Mark | null>(null);
  const positions = useMemo(() => holdings(data, on), [data, on]);
  const value = vestedValue(data, basisPrice, on);
  const reference = fmv === null ? null : vestedValue(data, fmv.price, on);
  const parts = valueParts(data, basisPrice, on);
  const fullDate = fullVestDate(data);
  const unvested = vestedValue(data, basisPrice, fullDate > on ? fullDate : on) - value;
  const events = useMemo(() => timeline(data, on), [data, on]);
  const nextVest = events.find((event) => event.kind === "vest");
  const vestedOptions = positions.reduce((sum, entry) => sum + entry.vestedOptions, 0);
  const strike = positions.reduce((sum, entry) => sum + entry.vestedOptions * entry.grant.strike, 0);
  const owned = positions.reduce((sum, entry) => sum + entry.owned, 0);
  const lots = data.grants.reduce((sum, grant) => sum + grant.lots.length, 0);
  const first = [data.company.fmv[0]?.date, data.marks[0]?.date].filter((date): date is string => date !== undefined).sort()[0] ?? addMonths(on, -24);
  const from = range === "All" ? first : addMonths(on, range === "1Y" ? -12 : -24);
  const fmvAt = (date: string) => [...data.company.fmv].sort((a, b) => b.date.localeCompare(a.date)).find((point) => point.date <= date)?.price ?? null;
  const caption =
    basis === "fmv" && fmv !== null
      ? `409A fair market value, ${monthYear(fmv.date)}`
      : basis === "secondary" && mark !== null
        ? `Latest ${mark.source} ${mark.kind}, ${shortDate(mark.date)}`
        : `${data.company.preferred.round || "Last round"} preferred${data.company.preferred.date ? `, ${monthYear(data.company.preferred.date)}` : ""}`;

  if (data.grants.length === 0) {
    return (
      <EmptyCard title="No grants yet">Add your option grants, RSUs or restricted stock on the Grants tab, or attach a grant document and the assistant will fill them in.</EmptyCard>
    );
  }

  return (
    <>
      <div className="eq-card">
        <div className="eq-hero-top">
          <div>
            <div className="eq-lbl">Vested value</div>
            <div className="eq-hero-v">{money(value)}</div>
            <div className="eq-hero-d">
              {basis === "fmv" || reference === null ? (
                <span className="muted">Valued at the 409A basis</span>
              ) : (
                <>
                  <span className={signClass(value - reference)}>
                    {value >= reference ? "▲" : "▼"} {money(value - reference)}
                    {reference > 0 ? ` (${percent(value / reference - 1)})` : ""}
                  </span>
                  <span className="faint">vs 409A basis</span>
                </>
              )}
            </div>
            <div className="xs faint" style={{ marginTop: 3 }}>
              {caption} · {money(basisPrice, 2)} per share
            </div>
            {unvested > 0.5 ? (
              <div className="eq-unvested">
                <span className="eq-tag">+{money(unvested)} unvested</span>
                <span className="faint xs">{money(value + unvested)} when fully vested</span>
              </div>
            ) : null}
          </div>
          <Seg label="Chart range" small value={range} options={(["1Y", "2Y", "All"] as const).map((id) => ({ id, label: id }))} onChange={setRange} />
        </div>
        <div className="eq-comp">
          <div>
            <div className="eq-lbl">Shares you own</div>
            <div className="v">{money(parts.owned)}</div>
            <div className="s">vested owned shares × price</div>
          </div>
          <div>
            <div className="eq-lbl">Vested options</div>
            <div className="v">{money(parts.options)}</div>
            <div className="s">{count(vestedOptions)} × (price − strike)</div>
          </div>
          <div>
            <div className="eq-lbl">Vested RSUs</div>
            <div className="v">{money(parts.rsus)}</div>
            <div className="s">settle at a liquidity event</div>
          </div>
        </div>
        <Readout mark={hover} fallback={mark} preferred={data.company.preferred.price} fmvAt={fmvAt} />
        <PriceChart fmv={data.company.fmv} marks={data.marks} preferred={data.company.preferred.price} from={from} to={on} height={190} variant="area" onHover={setHover} />
        <div className="eq-legend">
          <span>
            <i className="eq-sw" style={{ background: "#22c55e" }} />
            Secondary marks
          </span>
          <span>
            <i className="eq-sw" style={{ background: "var(--eq-ac)" }} />
            <Term id="409a">409A</Term> FMV
          </span>
          <span>
            <i className="eq-sw" style={{ background: "repeating-linear-gradient(90deg, var(--eq-tx2) 0 4px, transparent 4px 7px)" }} />
            <Term id="preferred-vs-common">Preferred</Term>
          </span>
        </div>
      </div>
      <VestingCard />
      <div className="eq-stats">
        <Stat label="Total incl. unvested" value={money(vestedValue(data, basisPrice, fullDate || on))} sub={fullDate ? `Fully vested ${shortDate(fullDate)}` : "Nothing left to vest"} />
        <Stat label="Cost to exercise vested" value={money(strike)} sub={`${count(vestedOptions)} vested options`} />
        <Stat label="Shares owned" value={count(owned)} sub={`${lots} exercised lot${lots === 1 ? "" : "s"}`} />
        <Stat label="Next vest" value={nextVest === undefined ? "None" : monthDay(nextVest.date)} sub={nextVest === undefined ? "Fully vested" : `${nextVest.title.replace(/ (vests|cliff)$/, "")} · ${nextVest.detail}`} />
      </div>
      <div className="eq-grid2">
        <div className="eq-card">
          <h3>Coming up</h3>
          <div style={{ marginTop: 6 }}>
            {events.slice(0, 4).map((event) => (
              <div key={event.id} className="eq-ev-row">
                <Dot color={KIND_STYLE[event.kind].color} />
                <div>
                  <div className="t">{event.title}</div>
                  <div className="d">{event.detail}</div>
                </div>
                <div className="w">
                  <div>{monthDay(event.date)}</div>
                  <div>{relativeDays(daysBetween(on, event.date))}</div>
                </div>
              </div>
            ))}
            {events.length === 0 ? <p className="small muted">Nothing scheduled.</p> : null}
          </div>
          <button type="button" className="eq-link" onClick={() => goTo("timeline")}>
            Full timeline
          </button>
        </div>
        <div className="eq-card">
          <h3>Grants</h3>
          <table className="eq-tbl" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>Grant</th>
                <th>Vested</th>
                <th className="r">Value</th>
              </tr>
            </thead>
            <tbody>
              {positions.map((entry) => (
                <tr key={entry.grant.id}>
                  <td>
                    <span className="eq-gid">{entry.grant.id}</span>
                    <TypeBadge type={entry.grant.type} />
                  </td>
                  <td style={{ width: "46%" }}>
                    <div className="small">
                      {count(entry.vested)} <span className="faint">/ {count(entry.grant.shares)}</span>
                    </div>
                    <VestBar owned={entry.owned} vested={entry.vested} shares={entry.grant.shares} />
                  </td>
                  <td className="r">{money(holdingValue(entry, basisPrice))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="eq-link" onClick={() => goTo("grants")}>
            All grant details
          </button>
        </div>
      </div>
    </>
  );
}
