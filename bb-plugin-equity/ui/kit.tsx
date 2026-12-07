import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GrantType, MarkKind } from "../engine/model";
import type { TaxBreakdown } from "../engine/tax";
import type { EventKind } from "../engine/timeline";
import { compactMoney } from "../engine/format";
import { useEquity } from "./context";

export const KIND_STYLE: Record<EventKind, { label: string; color: string }> = {
  vest: { label: "Vest", color: "var(--eq-up-fill)" },
  tax: { label: "Tax", color: "var(--eq-ac)" },
  deadline: { label: "Deadline", color: "var(--eq-amb)" },
  info: { label: "Info", color: "var(--eq-tx3)" },
};

const SOURCE_PALETTE = ["var(--eq-up-fill)", "var(--eq-sky)", "var(--eq-amb)", "var(--eq-pink)", "var(--eq-dn)", "var(--eq-tx2)"];
const KNOWN_SOURCES = ["Hiive", "Forge", "Caplight", "Company tender", "EquityZen"];

export function sourceColor(source: string): string {
  const known = KNOWN_SOURCES.indexOf(source);
  const index = known >= 0 ? known : [...source].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return SOURCE_PALETTE[index % SOURCE_PALETTE.length]!;
}

export const MARK_KIND_LABEL: Record<MarkKind, string> = { bid: "Bid", ask: "Ask", trade: "Trade", tender: "Tender", estimate: "Estimate" };

export const signClass = (value: number) => (value > 0.5 ? "up" : value < -0.5 ? "dn" : "");

export function taxParts(tax: TaxBreakdown, stateLabel = "State"): string {
  const parts: [string, number][] = [
    ["Fed", tax.federal],
    ["AMT", tax.amt],
    ["NIIT", tax.niit],
    ["Medicare", tax.medicare],
    ["SS", tax.socialSecurity],
    [stateLabel, tax.state],
    [`${stateLabel} AMT`, tax.stateAmt],
  ];
  return parts.filter(([, value]) => Math.abs(value) >= 1).map(([name, value]) => `${name} ${compactMoney(value)}`).join(" · ") || "None";
}

export function TypeBadge({ type }: { type: GrantType }) {
  return <span className={`eq-type ${type}`}>{type}</span>;
}

export function Dot({ color }: { color: string }) {
  return <span className="eq-dot" style={{ background: color }} />;
}

export function Spinner() {
  return <span className="eq-spin" aria-hidden />;
}

export function Seg<T extends string>({ value, options, onChange, small, label }: { value: T; options: readonly { id: T; label: ReactNode }[]; onChange: (value: T) => void; small?: boolean; label: string }) {
  return (
    <div className={`eq-seg${small ? " sm" : ""}`} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={option.id === value} className={option.id === value ? "on" : ""} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, bubble, ticks, onChange, aside }: { label: string; value: number; min: number; max: number; step?: number; bubble: string; ticks?: readonly string[]; onChange: (value: number) => void; aside?: ReactNode }) {
  const fraction = max > min ? (value - min) / (max - min) : 0;
  return (
    <div className="eq-field">
      <div className="eq-f-l">
        <span>{label}</span>
        {aside === undefined ? null : <span className="faint">{aside}</span>}
      </div>
      <div className="eq-rng" style={{ ["--f" as string]: fraction }}>
        <span className="eq-bub">{bubble}</span>
        <input type="range" aria-label={label} aria-valuetext={bubble} min={min} max={max} step={step} value={value} style={{ ["--p" as string]: `${fraction * 100}%` }} onChange={(event) => onChange(Number(event.target.value))} />
      </div>
      {ticks === undefined ? null : (
        <div className="eq-ticks">
          {ticks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Stepper({ value, onChange, step = 5, label }: { value: number; onChange: (value: number) => void; step?: number; label: string }) {
  const clamp = (next: number) => onChange(Math.max(0, Math.min(100, Math.round(next))));
  return (
    <span className="eq-step">
      <button type="button" aria-label={`Lower ${label}`} onClick={() => clamp(value - step)}>
        −
      </button>
      <input aria-label={label} inputMode="numeric" value={value} onChange={(event) => clamp(Number(event.target.value.replace(/\D/g, "")) || 0)} />
      <span>%</span>
      <button type="button" aria-label={`Raise ${label}`} onClick={() => clamp(value + step)}>
        +
      </button>
    </span>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub: string }) {
  return (
    <div className="eq-stat">
      <div className="eq-lbl">{label}</div>
      <div className="v">{value}</div>
      <div className="s" title={sub}>
        {sub}
      </div>
    </div>
  );
}

export function Term({ id, children }: { id: string; children: ReactNode }) {
  const { goTo } = useEquity();
  return (
    <button type="button" className="eq-link" style={{ marginTop: 0, fontSize: "inherit" }} onClick={() => goTo("learn", id)}>
      {children}
    </button>
  );
}

export function EmptyCard({ title, children, action = "Add a grant" }: { title: string; children: ReactNode; action?: string }) {
  const { goTo } = useEquity();
  return (
    <div className="eq-card eq-empty">
      <h2>{title}</h2>
      <p>{children}</p>
      <button type="button" className="eq-btn pri" onClick={() => goTo("grants")}>
        {action}
      </button>
    </div>
  );
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
