import { Fragment, useMemo, useState } from "react";
import { daysBetween, parseDay } from "../../engine/dates";
import { count, money, monthDay, relativeDays, shortDate } from "../../engine/format";
import { alerts, exerciseWindowEnd, isoToNsoDate, timeline, type EventKind, type TimelineEvent } from "../../engine/timeline";
import { holdings } from "../../engine/vesting";
import { useEquity } from "../context";
import { Dot, EmptyCard, KIND_STYLE, Term } from "../kit";

const KINDS: readonly EventKind[] = ["vest", "tax", "deadline", "info"];

const until = (days: number) => (days === 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${count(days)} days`);

const weekday = (iso: string) => parseDay(iso).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });

function byYear(events: readonly TimelineEvent[]): [string, TimelineEvent[]][] {
  const groups = new Map<string, TimelineEvent[]>();
  for (const event of events) {
    const year = event.date.slice(0, 4);
    groups.set(year, [...(groups.get(year) ?? []), event]);
  }
  return [...groups];
}

function Icon({ path }: { path: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}

const CLOCK = "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8ZM8 4.6V8l2.3 1.5";
const BELL = "M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3L4 11ZM6.6 14h2.8";

function Alerts() {
  const { data, on } = useEquity();
  const list = useMemo(() => alerts(data, on), [data, on]);
  return (
    <>
      {list.map((alert) => (
        <div key={alert.id} className="eq-callout" role="status">
          <div className="ic">
            <Icon path={BELL} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{alert.title}</b>
            <div className="muted small">{alert.detail}</div>
          </div>
          <div className="amb strong small" style={{ whiteSpace: "nowrap" }}>
            {until(alert.days)}
          </div>
        </div>
      ))}
    </>
  );
}

function IfYouLeft() {
  const { data, on } = useEquity();
  const vested = holdings(data, on).filter((entry) => entry.vestedOptions > 0);
  if (vested.length === 0) return null;
  const window = Math.min(...vested.map((entry) => entry.grant.exerciseWindowDays));
  const options = vested.reduce((sum, entry) => sum + entry.vestedOptions, 0);
  const cost = vested.reduce((sum, entry) => sum + entry.vestedOptions * entry.grant.strike, 0);
  const isos = vested.some((entry) => entry.grant.type === "ISO");
  return (
    <div className="eq-callout info">
      <div className="ic">
        <Icon path={CLOCK} />
      </div>
      <div>
        <div className="eq-lbl" style={{ color: "var(--eq-ac)" }}>
          {window}-day <Term id="ptep">post-termination exercise window</Term>
        </div>
        <div style={{ marginTop: 3, fontSize: 13.5 }}>
          If you left today: <b>exercise by {shortDate(exerciseWindowEnd(window, on))}</b> <span className="faint">({relativeDays(window)})</span>.
          {isos ? ` ISOs convert to NSOs after 3 months (${shortDate(isoToNsoDate(on))}).` : null}
        </div>
        <div className="muted small" style={{ marginTop: 3 }}>
          Exercising all {count(options)} vested options would cost {money(cost)} in strike before tax.
        </div>
      </div>
    </div>
  );
}

function Row({ event, on }: { event: TimelineEvent; on: string }) {
  const days = daysBetween(on, event.date);
  return (
    <div className="eq-tl-i">
      <div className="dt">
        {monthDay(event.date)}
        <div>{weekday(event.date)}</div>
      </div>
      <div className="rail">
        <Dot color={KIND_STYLE[event.kind].color} />
      </div>
      <div className="tt">
        {event.title}
        <div>{event.detail}</div>
      </div>
      <div className={`du${days <= 30 ? " soon" : ""}`}>{relativeDays(days)}</div>
    </div>
  );
}

function Events() {
  const { data, on } = useEquity();
  const events = useMemo(() => timeline(data, on), [data, on]);
  const [hidden, setHidden] = useState<ReadonlySet<EventKind>>(new Set());
  const toggle = (kind: EventKind) => setHidden((prev) => new Set(prev.has(kind) ? [...prev].filter((k) => k !== kind) : [...prev, kind]));
  const groups = byYear(events.filter((event) => !hidden.has(event.kind)));
  if (events.length === 0) {
    return (
      <EmptyCard title="Nothing on the calendar">Add a grant to see cliffs, vesting dates, 83(b) and exercise deadlines, and the dates your shares reach better tax treatment.</EmptyCard>
    );
  }
  return (
    <div className="eq-card">
      <div className="eq-card-h">
        <h3>Timeline</h3>
        <div className="eq-filters" role="group" aria-label="Filter events by kind">
          {KINDS.map((kind) => (
            <button key={kind} type="button" aria-pressed={!hidden.has(kind)} className={hidden.has(kind) ? "" : "on"} onClick={() => toggle(kind)}>
              <Dot color={KIND_STYLE[kind].color} />
              {KIND_STYLE[kind].label}
              <span className="faint">{events.filter((event) => event.kind === kind).length}</span>
            </button>
          ))}
        </div>
      </div>
      {groups.length === 0 ? (
        <div className="faint">No events for the selected kinds.</div>
      ) : (
        groups.map(([year, list]) => (
          <Fragment key={year}>
            <div className="eq-yr">{year}</div>
            {list.map((event) => (
              <Row key={event.id} event={event} on={on} />
            ))}
          </Fragment>
        ))
      )}
    </div>
  );
}

export function TimelineView() {
  return (
    <div className="eq-view">
      <Alerts />
      <IfYouLeft />
      <Events />
    </div>
  );
}
