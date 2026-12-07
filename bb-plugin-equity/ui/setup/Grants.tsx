import { useState, type ReactNode } from "react";
import { addMonths } from "../../engine/dates";
import { count, money, shortDate } from "../../engine/format";
import { GRANT_TYPES, isOption, type Grant, type GrantType } from "../../engine/model";
import { estimateKey } from "../../engine/setup";
import { Seg, TypeBadge } from "../kit";
import { errorMessage } from "../state";
import { useSetup } from "./context";
import { DefaultTag, FieldInput, FieldShell, StepHeader, StepNav, type FieldKind } from "./fields";
import type { HelpKey } from "./help";

type Defaulted = "vestStart" | "schedule" | "expiration" | "window";
type Value = string | number | null;

interface Draft {
  id: string;
  label: string;
  type: GrantType;
  grantDate: string | null;
  shares: number | null;
  strike: number | null;
  vestStart: string | null;
  vestMonths: number | null;
  cliffMonths: number | null;
  vestEvery: number | null;
  doubleTrigger: boolean;
  expiration: string | null;
  window: number | null;
}

const DEFAULTED: readonly Defaulted[] = ["vestStart", "schedule", "expiration", "window"];
const OPTION_ONLY: ReadonlySet<Defaulted> = new Set(["expiration", "window"]);
const STANDARD = { vestMonths: 48, cliffMonths: 12, vestEvery: 1 };
const OWNED = new Set(["grant", "lot", "exercises"]);
const TYPES = GRANT_TYPES.map((type) => ({ id: type, label: type }));
const SCHEDULES = [
  { id: "std", label: "4 yr · 1 yr cliff · monthly" },
  { id: "custom", label: "Custom" },
] as const;
const CUSTOM = [
  ["vestMonths", "Total months"],
  ["cliffMonths", "Cliff months"],
  ["vestEvery", "Every"],
] as const;
const TYPE_HINT: Record<GrantType, string> = {
  ISO: "Incentive stock option · the spread at exercise counts toward AMT",
  NSO: "Non-qualified option · the spread at exercise is ordinary income",
  RSU: "No strike · taxed as income when shares settle",
  RSA: "Shares bought up front · an 83(b) within 30 days matters",
};

const str = (value: Value) => (typeof value === "string" ? value : "");
const num = (value: Value) => (typeof value === "number" ? value : null);
const day = (value: Value) => (typeof value === "string" ? value : null);
const whole = (value: number | null): value is number => value !== null && Number.isInteger(value);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const span = (months: number) => (months % 12 === 0 ? `${months / 12} yr` : `${months} mo`);
const isStandard = (grant: Grant) => grant.vestMonths === 48 && grant.cliffMonths === 12 && grant.vestEvery === 1;
const applies = (field: Defaulted, type: GrantType) => isOption(type) || !OPTION_ONLY.has(field);

function rekey(keys: readonly string[], from: string, to: string | null): string[] {
  return keys.flatMap((key) => {
    const [kind = "", id, ...rest] = key.split(":");
    if (!OWNED.has(kind) || id !== from) return [key];
    return to === null ? [] : [[kind, to, ...rest].join(":")];
  });
}

function summary(grant: Grant): string {
  const price = grant.type === "RSU" ? null : `${money(grant.strike, 2)} ${grant.type === "RSA" ? "purchase price" : "strike"}`;
  const schedule = [span(grant.vestMonths), grant.cliffMonths > 0 ? `${span(grant.cliffMonths)} cliff` : "no cliff", grant.vestEvery > 1 ? `every ${grant.vestEvery} mo` : null];
  return [`${count(grant.shares)} shares`, price, `granted ${shortDate(grant.grantDate)}`, schedule.filter((part) => part !== null).join(", ")].filter((part) => part !== null).join(" · ");
}

const draftOf = (grant: Grant | null): Draft =>
  grant === null
    ? { id: "", label: "", type: "ISO", grantDate: null, shares: null, strike: null, vestStart: null, ...STANDARD, doubleTrigger: true, expiration: null, window: 90 }
    : { ...grant, doubleTrigger: grant.type === "RSU" ? grant.doubleTrigger : true, window: grant.exerciseWindowDays };

function validate(draft: Draft, others: readonly Grant[]): Omit<Grant, "lots"> | string {
  const id = draft.id.trim();
  const option = isOption(draft.type);
  if (id === "") return "Give the grant a name, like ISO-24.";
  if (others.some((grant) => grant.id === id)) return `Another grant is already called ${id}.`;
  if (draft.grantDate === null) return "Enter the grant date.";
  if (!whole(draft.shares) || draft.shares <= 0) return "Shares must be a positive whole number.";
  if (option && (draft.strike === null || draft.strike <= 0)) return "Enter the strike price from the notice.";
  if (!whole(draft.vestMonths) || draft.vestMonths < 1 || !whole(draft.vestEvery) || draft.vestEvery < 1) return "Vesting months and interval must be positive whole numbers.";
  const cliff = draft.cliffMonths ?? 0;
  if (!Number.isInteger(cliff) || cliff < 0 || cliff > draft.vestMonths) return "The cliff must be a whole number of months, no longer than the vesting.";
  const expiration = draft.expiration ?? addMonths(draft.grantDate, 120);
  if (option && expiration <= draft.grantDate) return "Expiration must be after the grant date.";
  if (option && (!whole(draft.window) || draft.window < 0)) return "The post-termination window must be a whole number of days.";
  return {
    id,
    label: draft.label.trim(),
    type: draft.type,
    grantDate: draft.grantDate,
    shares: draft.shares,
    strike: draft.type === "RSU" ? 0 : (draft.strike ?? 0),
    vestStart: draft.vestStart ?? draft.grantDate,
    vestMonths: draft.vestMonths,
    cliffMonths: cliff,
    vestEvery: draft.vestEvery,
    doubleTrigger: draft.type === "RSU" && draft.doubleTrigger,
    expiration,
    exerciseWindowDays: draft.window ?? 90,
  };
}

const PLUS = (
  <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
    <path d="M6 2v8M2 6h8" />
  </svg>
);

export function GrantsStep() {
  const { data } = useSetup();
  const [editing, setEditing] = useState<Grant | "new" | null>(data.grants.length === 0 ? "new" : null);
  const close = () => setEditing(null);
  return (
    <div className="ob-view">
      <StepHeader title="Add each grant from its notice">
        Values we filled in for you are tagged <span className="amb">Default</span> until you confirm them.
      </StepHeader>
      {data.grants.length === 0 ? null : (
        <div className="ob-glist">
          {data.grants.map((grant) =>
            editing !== "new" && editing?.id === grant.id ? <GrantEditor key={grant.id} grant={grant} onClose={close} /> : <GrantRow key={grant.id} grant={grant} onEdit={() => setEditing(grant)} />,
          )}
        </div>
      )}
      {editing === "new" ? (
        <GrantEditor grant={null} onClose={close} />
      ) : (
        <button type="button" className="ob-add" onClick={() => setEditing("new")}>
          {PLUS}
          {data.grants.length === 0 ? "Add a grant" : "Add another grant"}
        </button>
      )}
      <StepNav />
    </div>
  );
}

function GrantRow({ grant, onEdit }: { grant: Grant; onEdit: () => void }) {
  const { data } = useSetup();
  const defaults = DEFAULTED.filter((field) => data.setup.estimates.includes(estimateKey[field](grant.id))).length;
  return (
    <div className="ob-grant">
      <div className="l">
        <span className="eq-gid">{grant.id}</span>
        <TypeBadge type={grant.type} />
        {grant.label === "" ? null : <span className="faint small">&nbsp;{grant.label}</span>}
        <div className="xs">{summary(grant)}</div>
      </div>
      {defaults > 0 ? <span className="eq-st warn">{plural(defaults, "default")}</span> : null}
      <button type="button" className="eq-btn gh sm" aria-label={`Edit ${grant.id}`} onClick={onEdit}>
        Edit
      </button>
    </div>
  );
}

function GrantEditor({ grant, onClose }: { grant: Grant | null; onClose: () => void }) {
  const { data, update, ask } = useSetup();
  const [draft, setDraft] = useState(() => draftOf(grant));
  const [defaults, setDefaults] = useState<ReadonlySet<Defaulted>>(() => new Set(grant === null ? DEFAULTED : DEFAULTED.filter((field) => data.setup.estimates.includes(estimateKey[field](grant.id)))));
  const [initial] = useState(defaults);
  const [custom, setCustom] = useState(grant !== null && !isStandard(grant));
  const [vestHelp, setVestHelp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const option = isOption(draft.type);
  const pending = DEFAULTED.filter((field) => defaults.has(field) && applies(field, draft.type)).length;

  const touch = (field: Defaulted) =>
    setDefaults((current) => {
      const next = new Set(current);
      next.delete(field);
      return next;
    });
  const set = (patch: Partial<Draft>, field?: Defaulted) => {
    setDraft((current) => ({ ...current, ...patch }));
    if (field !== undefined) touch(field);
  };
  const setGrantDate = (grantDate: string | null) =>
    set({
      grantDate,
      ...(defaults.has("vestStart") ? { vestStart: grantDate } : {}),
      ...(defaults.has("expiration") && grantDate !== null ? { expiration: addMonths(grantDate, 120) } : {}),
    });

  const save = async () => {
    const result = validate(draft, data.grants.filter((other) => other.id !== grant?.id));
    if (typeof result === "string") return setError(result);
    setError(null);
    const from = grant?.id;
    const kept = DEFAULTED.filter((field) => defaults.has(field) && applies(field, result.type)).map((field) => estimateKey[field](result.id));
    const mine = DEFAULTED.map((field) => estimateKey[field](result.id));
    try {
      await update((next) => {
        const index = from === undefined ? -1 : next.grants.findIndex((other) => other.id === from);
        const saved: Grant = { ...result, lots: next.grants[index]?.lots ?? [] };
        if (index >= 0) next.grants[index] = saved;
        else next.grants.push(saved);
        next.grants.sort((a, b) => a.grantDate.localeCompare(b.grantDate));
        if (from !== undefined && from !== result.id) {
          next.setup.estimates = rekey(next.setup.estimates, from, result.id);
          next.setup.confirmed = rekey(next.setup.confirmed, from, result.id);
        }
        next.setup.estimates = [...next.setup.estimates.filter((key) => !mine.includes(key)), ...kept];
      });
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const remove = async () => {
    if (grant === null) return;
    try {
      await update((next) => {
        next.grants = next.grants.filter((other) => other.id !== grant.id);
        next.setup.estimates = rekey(next.setup.estimates, grant.id, null);
        next.setup.confirmed = rekey(next.setup.confirmed, grant.id, null);
      });
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const tag = (field: Defaulted) => (initial.has(field) ? <DefaultTag confirmed={!defaults.has(field)} onConfirm={() => touch(field)} /> : undefined);
  const slot = (label: string, kind: FieldKind, value: Value, onCommit: (value: Value) => void, extra: { help?: HelpKey; hint?: ReactNode; field?: Defaulted; suffix?: string; placeholder?: string } = {}) => (
    <FieldShell label={label} help={extra.help} hint={extra.hint} estimated={extra.field !== undefined && defaults.has(extra.field)} tag={extra.field === undefined ? undefined : tag(extra.field)}>
      <FieldInput kind={kind} label={label} value={value} placeholder={extra.placeholder} suffix={extra.suffix} onCommit={onCommit} />
    </FieldShell>
  );
  const askVestStart = () => ask(`I don't know the vesting start for ${draft.id.trim() || "my new grant"}${draft.grantDate === null ? "" : `, granted ${draft.grantDate}`}. Where can I find it, and what should I assume?`, { send: true });

  return (
    <div className="eq-card ob-editor">
      <div className="eq-card-h">
        <div>
          <h3>{grant === null ? "New grant" : `Edit ${grant.id}`}</h3>
          <div className="xs faint" style={{ marginTop: 2 }}>
            {pending > 0 ? `${plural(pending, "default")} to confirm` : "Copy these from the grant notice"}
          </div>
        </div>
        <button type="button" className="eq-icon-btn" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <FieldShell label="Type">
        <div className="ob-typerow">
          <Seg label="Grant type" value={draft.type} options={TYPES} onChange={(type) => set({ type })} />
          <span className="xs faint">{TYPE_HINT[draft.type]}</span>
        </div>
      </FieldShell>
      <div className="ob-form" style={{ marginTop: 18 }}>
        {slot("Grant name", "text", draft.id, (value) => set({ id: str(value) }), { hint: "Any short label, like the ID on Carta", placeholder: "ISO-24" })}
        {slot("Label", "text", draft.label, (value) => set({ label: str(value) }), { placeholder: "New hire, refresh, promotion…" })}
        {slot("Grant date", "date", draft.grantDate, (value) => setGrantDate(day(value)), { help: "grantDate" })}
        {slot("Shares", "number", draft.shares, (value) => set({ shares: num(value) }), { help: "shares" })}
        {draft.type === "RSU" ? (
          <FieldShell label="Double-trigger">
            <button type="button" className="ob-toggle" role="switch" aria-checked={draft.doubleTrigger} onClick={() => set({ doubleTrigger: !draft.doubleTrigger })}>
              <span className={`ob-sw${draft.doubleTrigger ? " on" : ""}`} />
              Settles only at a liquidity event
            </button>
          </FieldShell>
        ) : (
          slot(draft.type === "RSA" ? "Purchase price" : "Strike price", "money", draft.strike, (value) => set({ strike: num(value) }), { help: "strike" })
        )}
        {slot("Vesting start", "date", draft.vestStart, (value) => set({ vestStart: day(value) }, "vestStart"), {
          help: "vestStart",
          field: "vestStart",
          hint: (
            <>
              <button type="button" className="ob-lk" aria-expanded={vestHelp} onClick={() => setVestHelp(!vestHelp)}>
                I don't know my vesting start
              </button>
              {vestHelp ? (
                <div className="ob-help">
                  Usually your first day for a new-hire grant, or the grant date for a refresh. Carta shows it on the grant's Vesting tab. We used the grant date.
                  <div style={{ marginTop: 8 }}>
                    <button type="button" className="eq-btn gh sm" onClick={askVestStart}>
                      Ask the assistant
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ),
        })}
        <FieldShell label="Vesting schedule" help="schedule" estimated={defaults.has("schedule")} tag={tag("schedule")} hint={custom ? undefined : "The most common startup schedule"}>
          <Seg
            small
            label="Vesting schedule"
            value={custom ? "custom" : "std"}
            options={SCHEDULES}
            onChange={(choice) => {
              setCustom(choice === "custom");
              set(choice === "std" ? STANDARD : {}, "schedule");
            }}
          />
          {custom ? (
            <div className="ob-custom">
              {CUSTOM.map(([key, label]) => (
                <div key={key}>
                  <div className="ob-hint" style={{ margin: "0 0 4px" }}>
                    {label}
                  </div>
                  <FieldInput kind="number" label={label} value={draft[key]} placeholder={key === "cliffMonths" ? "0" : undefined} suffix={key === "vestEvery" ? "mo" : undefined} onCommit={(value) => set({ [key]: num(value) }, "schedule")} />
                </div>
              ))}
            </div>
          ) : null}
        </FieldShell>
        {option
          ? slot("Expiration", "date", draft.expiration, (value) => set({ expiration: day(value) }, "expiration"), { help: "expiration", field: "expiration", hint: defaults.has("expiration") ? "Grant date + 10 years" : undefined })
          : null}
        {option
          ? slot("Post-termination window", "number", draft.window, (value) => set({ window: num(value) }, "window"), { help: "window", field: "window", suffix: "days", placeholder: "90", hint: "Time to exercise after you leave. Some plans give years." })
          : null}
      </div>
      <div className="ob-ed-f">
        {error === null ? null : (
          <span className="eq-error" role="alert">
            {error}
          </span>
        )}
        <span className="ob-sp" />
        {grant === null ? null : (
          <button type="button" className="eq-btn gh sm danger" onClick={() => void remove()}>
            Delete
          </button>
        )}
        <button type="button" className="eq-btn gh sm" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="eq-btn pri sm" onClick={() => void save()}>
          Save grant
        </button>
      </div>
    </div>
  );
}
