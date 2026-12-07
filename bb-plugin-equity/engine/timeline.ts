import { addDays, addMonths, daysBetween, yearOf } from "./dates";
import { isOption, latestFmv, type EquityData } from "./model";
import { amtFreeIsos, qualifyingDate, vestedIsoOptions } from "./scenarios";
import { vestedAt, nextVest } from "./vesting";

export type EventKind = "vest" | "tax" | "deadline" | "info";

export type EventRule = "cliff" | "vest" | "full-vest" | "qualifies" | "long-term" | "83b" | "expires" | "amt-window" | "409a" | "filing";

export interface TimelineEvent {
  id: string;
  rule: EventRule;
  date: string;
  kind: EventKind;
  title: string;
  detail: string;
  grantId: string | null;
}

export interface Alert extends TimelineEvent {
  days: number;
}

const shares = (n: number) => n.toLocaleString("en-US");

export function timeline(data: EquityData, on: string): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const push = (event: Omit<TimelineEvent, "id">) => events.push({ ...event, id: `${event.rule}:${event.grantId ?? "-"}:${event.date}` });
  for (const grant of data.grants) {
    const unit = grant.type === "RSU" ? (grant.doubleTrigger ? "RSUs (double-trigger)" : "RSUs") : isOption(grant.type) ? "options" : "shares";
    const cliff = addMonths(grant.vestStart, grant.cliffMonths);
    if (grant.cliffMonths > 0 && cliff > on) push({ rule: "cliff", date: cliff, kind: "vest", title: `${grant.id} cliff`, detail: `${shares(vestedAt(grant, cliff))} ${unit} vest`, grantId: grant.id });
    const next = nextVest(grant, on);
    if (next !== null && next.date !== cliff) push({ rule: "vest", date: next.date, kind: "vest", title: `${grant.id} vests`, detail: `${shares(next.shares)} ${unit}`, grantId: grant.id });
    const end = addMonths(grant.vestStart, grant.vestMonths);
    if (end > on && end !== next?.date) push({ rule: "full-vest", date: end, kind: "vest", title: `${grant.id} fully vested`, detail: `${shares(grant.shares)} ${unit} in total`, grantId: grant.id });
    for (const lot of grant.lots) {
      const longTerm = addMonths(lot.date, 12);
      if (grant.type === "ISO") {
        const qualifies = qualifyingDate({ grantDate: grant.grantDate, exerciseDate: lot.date });
        if (qualifies > on) push({ rule: "qualifies", date: qualifies, kind: "tax", title: `${grant.id} lot qualifies`, detail: `${shares(lot.shares)} shares can be sold as a qualifying ISO disposition`, grantId: grant.id });
      } else if (longTerm > on) push({ rule: "long-term", date: longTerm, kind: "tax", title: `${grant.id} lot goes long-term`, detail: `${shares(lot.shares)} shares reach a one-year holding period`, grantId: grant.id });
      const deadline83b = addDays(lot.date, 30);
      if (lot.election83b === null && lot.shares > vestedAt(grant, lot.date) && deadline83b >= on) {
        push({ rule: "83b", date: deadline83b, kind: "deadline", title: `83(b) deadline for ${grant.id}`, detail: `File within 30 days of the ${lot.date} early exercise`, grantId: grant.id });
      }
    }
    if (isOption(grant.type) && grant.expiration > on) push({ rule: "expires", date: grant.expiration, kind: "deadline", title: `${grant.id} expires`, detail: "Unexercised options lapse", grantId: grant.id });
  }
  const year = yearOf(on);
  const yearEnd = `${year}-12-31`;
  if (vestedIsoOptions(data, on) > 0 && latestFmv(data.company) !== null) {
    push({ rule: "amt-window", date: yearEnd, kind: "deadline", title: "AMT-free exercise window closes", detail: `Up to ${shares(amtFreeIsos(data, on))} ISOs this tax year with $0 AMT`, grantId: null });
  }
  const fmv = latestFmv(data.company);
  if (fmv !== null) {
    const refresh = addMonths(fmv.date, 12);
    if (refresh > on) push({ rule: "409a", date: refresh, kind: "info", title: "409A valuation expires", detail: `The ${fmv.date} valuation is good for 12 months or until a material event`, grantId: null });
  }
  if (data.grants.some((grant) => grant.lots.some((lot) => yearOf(lot.date) === year))) {
    push({ rule: "filing", date: `${year + 1}-04-15`, kind: "tax", title: `${year} tax filing`, detail: "Form 3921 from the company; Form 6251 for ISO exercises", grantId: null });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

const ALERT_DAYS: Partial<Record<EventRule, number>> = { cliff: 30, qualifies: 45, "long-term": 45, "83b": 30, expires: 180, "amt-window": 31 };

export function alerts(data: EquityData, on: string): Alert[] {
  return timeline(data, on).flatMap((event) => {
    const window = ALERT_DAYS[event.rule];
    const days = daysBetween(on, event.date);
    return window !== undefined && days <= window ? [{ ...event, days }] : [];
  });
}

export const exerciseWindowEnd = (days: number, on: string) => addDays(on, days);

export const isoToNsoDate = (on: string) => addMonths(on, 3);
