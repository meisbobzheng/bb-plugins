import { useMemo, useState } from "react";
import { GRANT_TYPES, type GrantType } from "../../engine/model";
import { convertExtraction, selectAll, type Confidence, type Extraction, type Selection } from "../../extraction";
import { Spinner, TypeBadge } from "../kit";
import { useSetup } from "./context";
import { FieldInput, StepHeader, type FieldKind } from "./fields";

type Value = string | number | boolean | null;
interface Sourced {
  value: Value;
  confidence: Confidence;
  source: string;
}

interface Row {
  key: string;
  label: string;
  kind: FieldKind | "type" | "yesno";
  field: Sourced;
  fallback?: string;
  set: (value: Value) => void;
}

const CHIP: Record<Confidence | "missing", { label: string; className: string }> = {
  high: { label: "High", className: "eq-st ok" },
  medium: { label: "Medium", className: "eq-st wait" },
  low: { label: "Low", className: "eq-st warn" },
  missing: { label: "Missing", className: "eq-st warn" },
};

const level = (field: Sourced): Confidence | "missing" => (field.value === null ? "missing" : field.confidence);
const edited = (value: Value): Sourced => ({ value, confidence: "high", source: "edited by you" });

function FieldRow({ row, record }: { row: Row; record: string }) {
  const { ask } = useSetup();
  const chip = CHIP[level(row.field)];
  const input =
    row.kind === "type" ? (
      <select className="eq-input" aria-label={row.label} value={String(row.field.value ?? "")} onChange={(event) => row.set(event.target.value === "" ? null : event.target.value)}>
        <option value="">Choose…</option>
        {GRANT_TYPES.map((type) => (
          <option key={type}>{type}</option>
        ))}
      </select>
    ) : row.kind === "yesno" ? (
      <select className="eq-input" aria-label={row.label} value={row.field.value === null ? "" : row.field.value ? "yes" : "no"} onChange={(event) => row.set(event.target.value === "" ? null : event.target.value === "yes")}>
        <option value="">Unknown</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    ) : (
      <FieldInput kind={row.kind} label={row.label} value={typeof row.field.value === "boolean" ? null : row.field.value} placeholder={row.fallback} onCommit={(value) => row.set(value)} />
    );
  return (
    <div className="ob-row">
      <span className="k">{row.label}</span>
      <div className="ob-miss">
        {input}
        {row.field.value === null && row.fallback === undefined ? (
          <button type="button" className="ob-lk" onClick={() => ask(`The import didn't find the ${row.label.toLowerCase()} for ${record}. Where do I find it?`, { send: true })}>
            Ask assistant
          </button>
        ) : null}
      </div>
      <span className={chip.className}>{chip.label}</span>
      <span className="ob-src" title={row.field.source}>
        {row.field.value === null ? (row.fallback === undefined ? "not found in your files" : `${row.fallback} will be used`) : row.field.source || "—"}
      </span>
    </div>
  );
}

function Record({ title, badge, include, onToggle, rows, lowOnly }: { title: string; badge?: GrantType | null; include: boolean; onToggle: () => void; rows: Row[]; lowOnly: boolean }) {
  const shown = lowOnly ? rows.filter((row) => level(row.field) === "low" || level(row.field) === "missing") : rows;
  if (shown.length === 0) return null;
  return (
    <div className={`eq-card ob-rec${include ? "" : " off"}`} style={{ padding: "4px 18px 6px" }}>
      <label className="ob-rec-h">
        <input type="checkbox" checked={include} onChange={onToggle} />
        <b>{title}</b>
        {badge ? <TypeBadge type={badge} /> : null}
        <span className="ob-sp" />
        <span className="xs faint">{rows.filter((row) => row.field.value !== null).length} of {rows.length} fields found</span>
      </label>
      {shown.map((row) => (
        <FieldRow key={row.key} row={row} record={title} />
      ))}
    </div>
  );
}

export function ImportReview({ files, extraction: initial, onAccept, onCancel }: { files: readonly string[]; extraction: Extraction; onAccept: (extraction: Extraction, selection: Selection, then: "review" | "company") => Promise<string[]>; onCancel: () => void }) {
  const { data } = useSetup();
  const [extraction, setExtraction] = useState(initial);
  const [selection, setSelection] = useState<Selection>(() => selectAll(initial));
  const [lowOnly, setLowOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const patch = (mutate: (draft: Extraction) => void) =>
    setExtraction((current) => {
      const draft = structuredClone(current);
      mutate(draft);
      return draft;
    });

  const company = extraction.company;
  const companyRow = (key: keyof Extraction["company"], label: string, kind: FieldKind, fallback?: string): Row => ({ key, label, kind, fallback, field: company[key], set: (value) => patch((d) => void ((d.company[key] as Sourced) = edited(value))) });
  const companyRows: Row[] = [
    companyRow("name", "Company name", "text"),
    companyRow("round", "Last round", "text"),
    companyRow("preferredPrice", "Preferred price", "money"),
    companyRow("roundDate", "Round date", "date"),
    companyRow("postMoneyValuation", "Post-money valuation", "money"),
    companyRow("fullyDilutedShares", "Fully diluted shares", "number", company.postMoneyValuation.value !== null ? "An estimate from valuation ÷ price" : undefined),
    ...extraction.fmv.map((point, index): Row => ({ key: `fmv${index}`, label: `409A ${point.date}`, kind: "money", field: { value: point.price, confidence: "high", source: point.source }, set: (value) => patch((d) => void (d.fmv[index]!.price = typeof value === "number" ? value : point.price)) })),
  ];

  const grantRows = (index: number): Row[] => {
    const grant = extraction.grants[index]!;
    const type = grant.type.value;
    const option = type === "ISO" || type === "NSO";
    const row = (key: keyof typeof grant, label: string, kind: Row["kind"], fallback?: string): Row => ({ key, label, kind, fallback, field: grant[key], set: (value) => patch((d) => void ((d.grants[index]![key] as Sourced) = edited(value))) });
    return [
      row("id", "Grant id", "text"),
      row("type", "Type", "type"),
      row("grantDate", "Grant date", "date"),
      row("shares", "Shares", "number"),
      ...(type === "RSU" ? [row("doubleTrigger", "Double-trigger", "yesno")] : [row("strike", type === "RSA" ? "Purchase price" : "Exercise price", "money")]),
      row("vestStart", "Vesting start", "date", "The grant date"),
      row("vestMonths", "Vesting months", "number", "48 months"),
      row("cliffMonths", "Cliff months", "number", "A 12-month cliff"),
      row("vestEvery", "Vests every (months)", "number", "Monthly vesting"),
      ...(option ? [row("expiration", "Expiration", "date", "Grant date + 10 years"), row("exerciseWindowDays", "Window after leaving (days)", "number", "90 days")] : []),
    ];
  };

  const lotRows = (index: number): Row[] => {
    const lot = extraction.lots[index]!;
    const row = (key: "date" | "shares" | "fmv" | "election83b", label: string, kind: FieldKind, fallback?: string): Row => ({ key, label, kind, fallback, field: lot[key], set: (value) => patch((d) => void ((d.lots[index]![key] as Sourced) = edited(value))) });
    return [row("date", "Date", "date"), row("shares", "Shares", "number"), row("fmv", "FMV that day", "money", "The 409A in effect that day"), row("election83b", "83(b) filed", "date", "No 83(b)")];
  };

  const allRows = [...companyRows, ...extraction.grants.flatMap((_, index) => grantRows(index)), ...extraction.lots.flatMap((_, index) => lotRows(index))];
  const counts = { high: 0, medium: 0, low: 0, missing: 0 };
  for (const row of allRows) counts[level(row.field)] += 1;
  const preview = useMemo(() => convertExtraction(extraction, data, selection), [extraction, data, selection]);
  const records = (selection.company ? 1 : 0) + selection.grants.filter(Boolean).length + selection.lots.filter(Boolean).length;
  const grantsChosen = selection.grants.filter(Boolean).length;
  const lotsChosen = selection.lots.filter(Boolean).length;
  const accept = async (then: "review" | "company") => {
    setBusy(true);
    setProblems(await onAccept(extraction, selection, then));
    setBusy(false);
  };
  const toggle = (part: "grants" | "lots", index: number) => setSelection((current) => ({ ...current, [part]: current[part].map((value, at) => (at === index ? !value : value)) }));
  const summary = [grantsChosen > 0 ? `${grantsChosen} grant${grantsChosen === 1 ? "" : "s"}` : null, lotsChosen > 0 ? `${lotsChosen} exercise${lotsChosen === 1 ? "" : "s"}` : null, selection.company ? "company details" : null].filter(Boolean).join(", ");

  return (
    <div className="ob-view">
      <StepHeader title={`We found ${extraction.grants.length} grant${extraction.grants.length === 1 ? "" : "s"}${company.name.value ? " and your company details" : ""} in ${files.length} file${files.length === 1 ? "" : "s"}`}>
        Check each value against its source. Edit anything that's wrong and untick a record to leave it out.
      </StepHeader>
      <div className="ob-files">
        {files.map((file) => (
          <span key={file}>{file}</span>
        ))}
      </div>
      {extraction.notes === "" ? null : <div className="eq-callout info small">{extraction.notes}</div>}
      <div className="ob-bar">
        <div className="cnt">
          <span><i style={{ background: "var(--eq-up-fill)" }} />{counts.high} high</span>
          <span><i style={{ background: "var(--eq-tx3)" }} />{counts.medium} medium</span>
          <span><i style={{ background: "var(--eq-amb)" }} />{counts.low} low</span>
          <span><i style={{ border: "1.5px solid var(--eq-amb)" }} />{counts.missing} missing</span>
        </div>
        <span className="ob-sp" />
        <label className="ob-toggle">
          <button type="button" className={`ob-sw${lowOnly ? " on" : ""}`} aria-pressed={lowOnly} aria-label="Show only low confidence" onClick={() => setLowOnly(!lowOnly)} />
          Show only low confidence
        </label>
      </div>
      <Record title="Company" include={selection.company} onToggle={() => setSelection({ ...selection, company: !selection.company })} rows={companyRows} lowOnly={lowOnly} />
      {extraction.grants.map((grant, index) => (
        <Record key={`g${index}`} title={`Grant ${grant.id.value ?? index + 1}`} badge={grant.type.value} include={selection.grants[index] === true} onToggle={() => toggle("grants", index)} rows={grantRows(index)} lowOnly={lowOnly} />
      ))}
      {extraction.lots.map((lot, index) => (
        <Record key={`l${index}`} title={`Exercise ${lot.grantId} · ${lot.date.value ?? "date unknown"}`} include={selection.lots[index] === true} onToggle={() => toggle("lots", index)} rows={lotRows(index)} lowOnly={lowOnly} />
      ))}
      <div className="ob-accept">
        <div className="txt">
          <b>
            {records} of {1 + extraction.grants.length + extraction.lots.length} records selected
          </b>
          {[...preview.problems, ...problems].length > 0 ? <span className="amb">{[...new Set([...preview.problems, ...problems])].join(" ")}</span> : counts.missing > 0 ? `${counts.missing} missing values become gaps you can fill in the wizard` : "Everything needed was found"}
        </div>
        <button type="button" className="ob-lk faint" onClick={onCancel}>
          Start over
        </button>
        <button type="button" className="eq-btn gh" disabled={busy || records === 0} onClick={() => void accept("company")}>
          Fix in the wizard
        </button>
        <button type="button" className="eq-btn pri" disabled={busy || records === 0} onClick={() => void accept("review")}>
          {busy ? <Spinner /> : null}
          Accept {summary || "nothing"}
        </button>
      </div>
    </div>
  );
}

export function Reading({ files }: { files: readonly string[] }) {
  return (
    <div className="ob-view">
      <StepHeader title="Reading your files">Your local claude is reading each file and noting where every value came from. This takes about a minute.</StepHeader>
      <div className="eq-card ob-reading">
        <Spinner />
        {files.join(", ")}
      </div>
    </div>
  );
}
