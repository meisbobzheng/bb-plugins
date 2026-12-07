import { useEffect, useRef, useState, type ReactNode } from "react";
import { isIsoDay } from "../../engine/dates";
import { parseAmount } from "../../engine/format";
import { estimateKey as ESTIMATE_KEYS, SETUP_STEPS } from "../../engine/setup";
import { useSetup } from "./context";
import { HELP, type HelpKey } from "./help";

export type FieldKind = "text" | "date" | "money" | "number";

const display = (kind: FieldKind, value: string | number | null) => {
  if (value === null || value === "" || (typeof value === "number" && value === 0 && kind !== "text")) return "";
  if (typeof value === "number") return kind === "money" ? String(value) : value.toLocaleString("en-US");
  return value;
};

export function parseField(kind: FieldKind, text: string): string | number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (kind === "text") return trimmed;
  if (kind === "date") return isIsoDay(trimmed) ? trimmed : undefined;
  const amount = parseAmount(trimmed);
  return amount === null || amount < 0 ? undefined : amount;
}

export function DefaultTag({ confirmed, onConfirm, label = "Default" }: { confirmed: boolean; onConfirm: () => void; label?: string }) {
  return confirmed ? (
    <span className="ob-tag ok">Confirmed</span>
  ) : (
    <button type="button" className="ob-tag def" title={`Filled with ${label === "Default" ? "a default" : "an estimate"}. Click to confirm it.`} onClick={onConfirm}>
      {label}
    </button>
  );
}

export function FieldShell({ label, help, tag, wide, hint, estimated, children }: { label: string; help?: HelpKey; tag?: ReactNode; wide?: boolean; hint?: ReactNode; estimated?: boolean; children: ReactNode }) {
  const { ask } = useSetup();
  const [open, setOpen] = useState(false);
  const info = help === undefined ? null : HELP[help];
  return (
    <div className={`ob-f${wide ? " wide" : ""}${estimated ? " is-def" : ""}`}>
      <div className="ob-fl">
        {label}
        {tag}
        <span className="ob-sp" />
        {info === null ? null : (
          <button type="button" className={`ob-q${open ? " on" : ""}`} aria-label={`I don't know my ${label.toLowerCase()}`} aria-expanded={open} title="I don't know" onClick={() => setOpen(!open)}>
            ?
          </button>
        )}
      </div>
      {children}
      {hint === undefined ? null : <div className="ob-hint">{hint}</div>}
      {open && info !== null ? (
        <div className="ob-pop" role="note">
          <b>{info.title}</b>
          {info.text}
          <div className="acts">
            <button
              type="button"
              className="eq-btn pri sm"
              onClick={() => {
                setOpen(false);
                ask(`I don't know my ${label.toLowerCase()}. Where can I find it, and can you estimate it from what I've entered?`, { send: true });
              }}
            >
              Ask the assistant
            </button>
            <button type="button" className="ob-lk faint" onClick={() => setOpen(false)}>
              Leave blank for now
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function FieldInput({ kind, value, onCommit, label, placeholder, suffix }: { kind: FieldKind; value: string | number | null; onCommit: (value: string | number | null) => void; label: string; placeholder?: string; suffix?: string }) {
  const [text, setText] = useState(display(kind, value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(display(kind, value));
  }, [kind, value]);
  const parsed = parseField(kind, text);
  const commit = () => {
    focused.current = false;
    if (parsed === undefined) return;
    if (parsed !== (value === "" || value === 0 ? null : value)) onCommit(parsed);
  };
  return (
    <div className="ob-in">
      {kind === "money" ? <span className="pre">$</span> : null}
      <input
        className="eq-input"
        aria-label={label}
        aria-invalid={parsed === undefined || undefined}
        type={kind === "date" ? "date" : "text"}
        inputMode={kind === "money" ? "decimal" : kind === "number" ? "numeric" : undefined}
        placeholder={placeholder}
        value={text}
        onFocus={() => (focused.current = true)}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        }}
      />
      {suffix === undefined ? null : <span className="suf">{suffix}</span>}
    </div>
  );
}

export function Field({ label, help, kind, value, onCommit, placeholder, hint, wide, suffix, estimateKey }: { label: string; help?: HelpKey; kind: FieldKind; value: string | number | null; onCommit: (value: string | number | null) => void; placeholder?: string; hint?: ReactNode; wide?: boolean; suffix?: string; estimateKey?: string }) {
  const { data, setEstimate } = useSetup();
  const estimated = estimateKey !== undefined && data.setup.estimates.includes(estimateKey);
  return (
    <FieldShell label={label} help={help} wide={wide} hint={hint} estimated={estimated} tag={estimated && estimateKey !== undefined ? <DefaultTag confirmed={false} label={estimateKey === ESTIMATE_KEYS.fullyDiluted ? "Estimate" : "Default"} onConfirm={() => void setEstimate(estimateKey, false)} /> : undefined}>
      <FieldInput
        kind={kind}
        label={label}
        value={value}
        placeholder={placeholder}
        suffix={suffix}
        onCommit={(next) => {
          onCommit(next);
          if (estimated && estimateKey !== undefined) void setEstimate(estimateKey, false);
        }}
      />
    </FieldShell>
  );
}

export function StepHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { step } = useSetup();
  const index = SETUP_STEPS.findIndex((item) => item.id === step);
  return (
    <div className="ob-h">
      <div className="eyebrow">
        Step {index + 1} · {SETUP_STEPS[index]?.label}
      </div>
      <h2>{title}</h2>
      {children === undefined ? null : <p>{children}</p>}
    </div>
  );
}

export function StepNav({ nextLabel, onNext, skip = true }: { nextLabel?: string; onNext?: () => void | Promise<void>; skip?: boolean }) {
  const { step, back, next } = useSetup();
  const index = SETUP_STEPS.findIndex((item) => item.id === step);
  const following = SETUP_STEPS[index + 1];
  return (
    <div className="ob-nav">
      {index > 0 ? (
        <button type="button" className="eq-btn gh" onClick={back}>
          Back
        </button>
      ) : null}
      <span className="ob-sp" />
      {skip && following !== undefined ? (
        <button type="button" className="ob-lk faint" onClick={next}>
          Skip for now
        </button>
      ) : null}
      {following === undefined ? null : (
        <button
          type="button"
          className="eq-btn pri"
          onClick={async () => {
            await onNext?.();
            next();
          }}
        >
          {nextLabel ?? `Next: ${following.label}`} →
        </button>
      )}
    </div>
  );
}
