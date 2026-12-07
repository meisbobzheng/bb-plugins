import { Fragment, useState } from "react";
import { addDays, addMonths, daysBetween } from "../../engine/dates";
import { count, money, shortDate } from "../../engine/format";
import type { EquityData, Grant, Lot } from "../../engine/model";
import { estimateKey, exercisesAnswered, fmvOn } from "../../engine/setup";
import { ownedShares, vestedAt } from "../../engine/vesting";
import { Seg, TypeBadge } from "../kit";
import { useSetup } from "./context";
import { FieldInput, StepHeader, StepNav } from "./fields";

type LotDraft = Pick<Lot, "id" | "election83b"> & { date: string | null; shares: number | null; fmv: number | null };
type Answer = "yes" | "no" | "";

const YES_NO = [
  { id: "yes", label: "Yes" },
  { id: "no", label: "No" },
] as const;
const NO_YES = [YES_NO[1], YES_NO[0]] as const;

const blank = (): LotDraft => ({ id: `lot-${Date.now().toString(36)}`, date: null, shares: null, fmv: null, election83b: null });
const verb = (grant: Grant) => (grant.type === "RSA" ? "purchase" : "exercise");

function flag(draft: EquityData, key: string, estimated: boolean) {
  draft.setup.estimates = draft.setup.estimates.filter((candidate) => candidate !== key);
  if (estimated) draft.setup.estimates.push(key);
}

function addLot(draft: EquityData, grantId: string, lot: LotDraft & { date: string; shares: number }) {
  const grant = draft.grants.find((candidate) => candidate.id === grantId);
  if (grant === undefined) return;
  const point = fmvOn(draft.company.fmv, lot.date);
  grant.lots = [...grant.lots, { ...lot, fmv: lot.fmv ?? point?.price ?? 0 }].sort((a, b) => a.date.localeCompare(b.date));
  flag(draft, estimateKey.lotFmv(grantId, lot.id), lot.fmv === null && point !== null);
}

function patchLot(draft: EquityData, grantId: string, lotId: string, patch: Partial<LotDraft>) {
  const grant = draft.grants.find((candidate) => candidate.id === grantId);
  const lot = grant?.lots.find((candidate) => candidate.id === lotId);
  if (grant === undefined || lot === undefined) return;
  const key = estimateKey.lotFmv(grantId, lotId);
  if (typeof patch.date === "string") {
    lot.date = patch.date;
    grant.lots.sort((a, b) => a.date.localeCompare(b.date));
  }
  if (typeof patch.shares === "number") lot.shares = patch.shares;
  if ("election83b" in patch) lot.election83b = patch.election83b ?? null;
  if (typeof patch.fmv === "number") {
    lot.fmv = patch.fmv;
    flag(draft, key, false);
    return;
  }
  const point = fmvOn(draft.company.fmv, lot.date);
  if (point !== null && (patch.fmv === null || (patch.date !== undefined && draft.setup.estimates.includes(key)))) {
    lot.fmv = point.price;
    flag(draft, key, true);
  }
}

const SPARK = (
  <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <path d="M8 1.5c.4 2.9 1.6 4.1 4.5 4.5-2.9.4-4.1 1.6-4.5 4.5C7.6 7.6 6.4 6.4 3.5 6c2.9-.4 4.1-1.6 4.5-4.5Z" />
  </svg>
);

export function ExercisesStep() {
  const { data, go } = useSetup();
  const grants = data.grants.filter((grant) => grant.type !== "RSU");
  return (
    <div className="ob-view">
      <StepHeader title="Have you exercised anything?">Exercises change your taxes and holding periods. We prefill the FMV on each date from your 409A history.</StepHeader>
      {grants.map((grant) => (
        <GrantLots key={grant.id} grant={grant} />
      ))}
      {grants.length > 0 ? null : (
        <div className="eq-card">
          <p className="muted">{data.grants.length === 0 ? "Add a grant first, then come back to record any exercises." : "Only RSUs so far. They settle on their own, so there's nothing to exercise."}</p>
          {data.grants.length === 0 ? (
            <button type="button" className="eq-btn gh sm" style={{ marginTop: 12 }} onClick={() => go("grants")}>
              Add a grant
            </button>
          ) : null}
        </div>
      )}
      <StepNav />
    </div>
  );
}

function GrantLots({ grant }: { grant: Grant }) {
  const { data, on, update, confirm } = useSetup();
  const [pending, setPending] = useState<LotDraft[]>([]);
  const [open, setOpen] = useState(false);
  const answeredKey = exercisesAnswered(grant.id);
  const answered = data.setup.confirmed.includes(answeredKey);
  const saved = (id: string) => grant.lots.some((lot) => lot.id === id);
  const rows: LotDraft[] = [...grant.lots, ...pending.filter((lot) => !saved(lot.id))];
  const answer: Answer = rows.length > 0 || open ? "yes" : answered ? "no" : "";
  const question = grant.type === "RSA" ? `Record your purchase of ${grant.id}` : `Have you exercised any of ${grant.id}?`;

  const onAnswer = (value: Answer) => {
    if (value === "yes") {
      setOpen(true);
      if (rows.length === 0) setPending([blank()]);
      if (answered)
        void update((draft) => {
          draft.setup.confirmed = draft.setup.confirmed.filter((key) => key !== answeredKey);
        });
    } else if (value === "no" && grant.lots.length === 0) {
      setOpen(false);
      setPending([]);
      void confirm(answeredKey);
    }
  };

  const change = (id: string, patch: Partial<LotDraft>) => {
    if (saved(id)) return void update((draft) => patchLot(draft, grant.id, id, patch));
    const current = pending.find((lot) => lot.id === id);
    if (current === undefined) return;
    const next = { ...current, ...patch };
    setPending((list) => list.map((lot) => (lot.id === id ? next : lot)));
    const { date, shares } = next;
    if (date === null || shares === null) return;
    void update((draft) => addLot(draft, grant.id, { ...next, date, shares })).then(() => setPending((list) => list.filter((lot) => lot.id !== id)));
  };

  const remove = (id: string) => {
    if (!saved(id)) return setPending((list) => list.filter((lot) => lot.id !== id));
    void update((draft) => {
      const target = draft.grants.find((candidate) => candidate.id === grant.id);
      if (target !== undefined) target.lots = target.lots.filter((lot) => lot.id !== id);
      flag(draft, estimateKey.lotFmv(grant.id, id), false);
    });
  };

  return (
    <div className="eq-card">
      <div className="ob-qh">
        <div>
          <h3>
            {question}
            <TypeBadge type={grant.type} />
          </h3>
          <div className="xs">
            {count(grant.shares)} shares at {money(grant.strike, 2)} · {count(vestedAt(grant, on))} vested · {count(ownedShares(grant))} {grant.type === "RSA" ? "purchased" : "exercised"}
          </div>
        </div>
        <Seg<Answer> small label={question} value={answer} options={YES_NO} onChange={onAnswer} />
      </div>
      {rows.length === 0 ? null : (
        <div className="ob-lots">
          <div className="ob-lot h" aria-hidden>
            <span>Date</span>
            <span>Shares</span>
            <span>FMV that day</span>
            <span>83(b) filed?</span>
          </div>
          {rows.map((lot, index) => (
            <Fragment key={lot.id}>
              <LotRow
                name={`${grant.id} ${verb(grant)} ${index + 1}`}
                lot={lot}
                fromHistory={saved(lot.id) ? data.setup.estimates.includes(estimateKey.lotFmv(grant.id, lot.id)) : lot.fmv === null}
                onChange={(patch) => change(lot.id, patch)}
                onRemove={() => remove(lot.id)}
              />
              <EarlyNote grant={grant} lot={lot} />
            </Fragment>
          ))}
          <button type="button" className="ob-lk" style={{ alignSelf: "flex-start" }} onClick={() => setPending((list) => [...list, blank()])}>
            + Add {verb(grant)}
          </button>
        </div>
      )}
    </div>
  );
}

function LotRow({ name, lot, fromHistory, onChange, onRemove }: { name: string; lot: LotDraft; fromHistory: boolean; onChange: (patch: Partial<LotDraft>) => void; onRemove: () => void }) {
  const { data } = useSetup();
  const [filed, setFiled] = useState(lot.election83b !== null);
  const point = lot.date === null ? null : fmvOn(data.company.fmv, lot.date);
  return (
    <div className="ob-lot">
      <FieldInput kind="date" label={`${name} date`} value={lot.date} onCommit={(value) => {
          if (typeof value === "string") onChange({ date: value });
        }} />
      <FieldInput kind="number" label={`${name} shares`} value={lot.shares} placeholder="Shares" onCommit={(value) => {
          if (typeof value === "number" && value > 0) onChange({ shares: Math.round(value) });
        }} />
      <div>
        <FieldInput kind="money" label={`${name} FMV`} value={lot.fmv ?? point?.price ?? null} placeholder="FMV" onCommit={(value) => onChange({ fmv: typeof value === "number" && value > 0 ? value : null })} />
        {fromHistory && point !== null ? (
          <div className="ob-hint">
            {SPARK}from 409A {point.date}
          </div>
        ) : null}
      </div>
      <div className="ob-83">
        <Seg
          small
          label={`${name} 83(b) filed`}
          value={filed ? "yes" : "no"}
          options={NO_YES}
          onChange={(value) => {
            setFiled(value === "yes");
            if (value === "no" && lot.election83b !== null) onChange({ election83b: null });
          }}
        />
        {filed ? <FieldInput kind="date" label={`${name} 83(b) date`} value={lot.election83b} placeholder="Date filed" onCommit={(value) => onChange({ election83b: typeof value === "string" ? value : null })} /> : null}
        <span className="ob-sp" />
        <button type="button" className="eq-icon-btn" aria-label={`Remove ${name}`} onClick={onRemove}>
          ×
        </button>
      </div>
    </div>
  );
}

function EarlyNote({ grant, lot }: { grant: Grant; lot: LotDraft }) {
  if (lot.date === null || lot.shares === null) return null;
  const vested = vestedAt(grant, lot.date);
  if (lot.shares <= vested) return null;
  if (lot.election83b !== null) {
    const days = daysBetween(lot.date, lot.election83b);
    return (
      <div>
        <span className={`eq-st ${days >= 0 && days <= 30 ? "ok" : "warn"}`}>
          Early {verb(grant)} · 83(b) filed {days} days after{days > 30 ? "; the limit is 30" : ""}
        </span>
      </div>
    );
  }
  const cliff = addMonths(grant.vestStart, grant.cliffMonths);
  return (
    <div className="eq-callout" role="status">
      <div className="ic" aria-hidden>
        !
      </div>
      <div>
        <b>
          {count(lot.shares)} shares is more than the {count(vested)} vested on {shortDate(lot.date)}.
        </b>{" "}
        {lot.date < cliff ? `${grant.id}'s cliff was ${shortDate(cliff)}` : "Part of it was unvested"}, so this looks like an early {verb(grant)}. Unvested shares can be bought back if you leave, and an 83(b) filed within 30 days (by{" "}
        {shortDate(addDays(lot.date, 30))}) decides how they're taxed. If you filed one, mark 83(b) Yes and add the date.
      </div>
    </div>
  );
}
