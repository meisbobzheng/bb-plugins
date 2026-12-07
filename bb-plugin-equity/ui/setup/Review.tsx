import type { ReactNode } from "react";
import { count, money, shortDate } from "../../engine/format";
import { latestFmv, type SetupStep } from "../../engine/model";
import { canFinish, SETUP_STEPS, type ChecklistItem, type Finding } from "../../engine/setup";
import { nextVest, ownedShares, vestedValue } from "../../engine/vesting";
import { useSetup } from "./context";
import { StepHeader } from "./fields";

type Icon = "ok" | "warn" | "opt";

interface Estimate {
  id: string;
  step: SetupStep;
  label: string;
  detail: string | null;
  keys: string[];
}

const RING = 2 * Math.PI * 40;
const PREFIX = "estimate:";

const CHECK = (
  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2.5 6.2 5 8.6 9.5 3.6" />
  </svg>
);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const keyOf = (finding: Finding) => finding.key.slice(PREFIX.length);

function itemFor(key: string): string {
  const [kind, id] = key.split(":");
  if (kind === "grant") return `grant:${id}`;
  if (kind === "lot") return `exercises:${id}`;
  return key;
}

function estimates(items: readonly ChecklistItem[], findings: readonly Finding[]): Estimate[] {
  const info = findings.filter((finding) => finding.level === "info");
  const grouped = items.filter((item) => item.status === "estimate");
  const owned = (item: ChecklistItem) => info.filter((finding) => itemFor(keyOf(finding)) === item.key);
  return [
    ...grouped.map((item) => ({ id: item.key, step: item.step, label: item.label, detail: owned(item).map((finding) => finding.message).join("; ") || null, keys: owned(item).map(keyOf) })),
    ...info.filter((finding) => !grouped.some((item) => item.key === itemFor(keyOf(finding)))).map((finding) => ({ id: finding.key, step: finding.step, label: finding.message, detail: null, keys: [keyOf(finding)] })),
  ];
}

function Row({ icon, label, detail, children }: { icon: Icon; label: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="ob-item">
      <span className={`ob-ck ${icon}`} aria-hidden>
        {icon === "ok" ? CHECK : icon === "warn" ? "!" : null}
      </span>
      <div>
        {label}
        {detail === undefined || detail === null ? null : <div className="d">{detail}</div>}
      </div>
      <span style={{ display: "flex", gap: 12, alignItems: "center" }}>{children}</span>
    </div>
  );
}

const group = (title: string, rows: readonly ReactNode[]) =>
  rows.length === 0 ? null : (
    <>
      <div className="ob-grp">{title}</div>
      {rows}
    </>
  );

export function ReviewStep() {
  const { data, review, go, update, finish, later } = useSetup();
  const { items, findings, percent } = review;
  const status = (key: string) => items.find((item) => item.key === key)?.status;
  const toConfirm = estimates(items, findings);
  const missing = items.filter((item) => item.status === "missing");
  const warnings = findings.filter((finding) => finding.level === "warning");
  const optional = items.filter((item) => item.status === "optional");
  const done = items.filter((item) => item.status === "done");
  const ready = canFinish(review);
  const needs = [
    status("company.name") === "missing" ? "a company name" : null,
    status("company.fmv") === "missing" ? "a 409A" : null,
    items.some((item) => item.key.startsWith("grant:") && item.status !== "missing") ? null : "one grant",
  ].filter((need) => need !== null);
  const summary = [
    ready ? "Ready to use" : `Still needs ${needs.join(", ")}`,
    toConfirm.length > 0 ? `${plural(toConfirm.length, "estimate")} to confirm` : null,
    warnings.length > 0 ? `${plural(warnings.length, "thing")} to check` : null,
    optional.length > 0 ? `${plural(optional.length, "optional detail")} missing` : null,
  ].filter((part) => part !== null);

  const goTo = (step: SetupStep, text = "Go") => (
    <button type="button" className="ob-lk" aria-label={`${text}: ${SETUP_STEPS.find((entry) => entry.id === step)?.label ?? step}`} onClick={() => go(step)}>
      {text}
    </button>
  );
  const clear = (keys: readonly string[]) =>
    void update((draft) => {
      draft.setup.estimates = draft.setup.estimates.filter((key) => !keys.includes(key));
    });

  return (
    <div className="ob-view">
      <StepHeader title="Review and finish">Nothing here blocks you. Estimates show an amber tag across Equity until you confirm them.</StepHeader>
      <div className="eq-card">
        <div className="ob-score">
          <div className="ob-ring">
            <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden>
              <circle cx="48" cy="48" r="40" fill="none" stroke="var(--eq-line2)" strokeWidth="8" />
              <circle cx="48" cy="48" r="40" fill="none" stroke="var(--eq-up-fill)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(RING * percent) / 100} ${RING}`} transform="rotate(-90 48 48)" />
            </svg>
            <b>{percent}%</b>
          </div>
          <div>
            <h3>{percent}% complete</h3>
            <div className="muted" style={{ marginTop: 3 }}>
              {summary.join(" · ")}
            </div>
          </div>
        </div>
        {group(
          "Estimates to confirm",
          toConfirm.map((entry) => (
            <Row key={entry.id} icon="warn" label={entry.label} detail={entry.detail}>
              {goTo(entry.step)}
              {entry.keys.length === 0 ? null : (
                <button type="button" className="eq-btn gh sm" onClick={() => clear(entry.keys)}>
                  Confirm
                </button>
              )}
            </Row>
          )),
        )}
        {group(
          "Missing",
          missing.map((item) => (
            <Row key={item.key} icon="warn" label={item.label}>
              {goTo(item.step)}
            </Row>
          )),
        )}
        {group(
          "Check these",
          warnings.map((finding) => (
            <Row key={finding.key} icon="warn" label={finding.message}>
              {goTo(finding.step)}
            </Row>
          )),
        )}
        {group("Optional", [
          ...optional.map((item) => (
            <Row key={item.key} icon="opt" label={item.label} detail={item.key === "company.series" ? "Needed for an accurate waterfall in Scenarios" : undefined}>
              {goTo(item.step, "Add")}
            </Row>
          )),
          ...(data.marks.length > 0 ? [] : [<Row key="marks" icon="opt" label="Secondary quotes" detail="Add later on the Secondary tab, or ask the assistant to find some" />]),
        ])}
        {done.length === 0 ? null : (
          <details>
            <summary className="ob-grp" style={{ cursor: "pointer" }}>
              Done · {done.length}
            </summary>
            {done.map((item) => (
              <Row key={item.key} icon="ok" label={item.label} />
            ))}
          </details>
        )}
      </div>
      <Preview />
      <div className="ob-finish">
        <button type="button" className="eq-btn pri" disabled={!ready} onClick={() => void finish()}>
          Finish setup
        </button>
        <button type="button" className="ob-lk faint" onClick={() => void later()}>
          Finish later
        </button>
        <span className="ob-sp" />
        <span className="xs faint">{ready ? "You can change anything later from each tab" : `To finish, add ${needs.join(", ")}`}</span>
      </div>
    </div>
  );
}

function Preview() {
  const { data, on } = useSetup();
  const { company, grants } = data;
  const price = company.preferred.price;
  if (price <= 0 || grants.length === 0) {
    return (
      <div className="eq-card ob-preview">
        <div className="eq-lbl">Your Overview will open with</div>
        <p className="muted" style={{ marginTop: 6 }}>
          Add the preferred price and a grant to preview your vested value.
        </p>
      </div>
    );
  }
  const fmv = latestFmv(company);
  const owned = grants.reduce((sum, grant) => sum + ownedShares(grant), 0);
  const next = grants
    .map((grant) => nextVest(grant, on))
    .filter((vest) => vest !== null)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const tiles = [
    fmv === null ? null : { label: "At 409A basis", value: money(vestedValue(data, fmv.price, on)) },
    owned > 0 ? { label: "Shares owned", value: count(owned) } : null,
    next === undefined ? { label: "Grants", value: count(grants.length) } : { label: "Next vest", value: `${count(next.shares)} on ${shortDate(next.date)}` },
  ].filter((tile) => tile !== null);
  return (
    <div className="eq-card ob-preview">
      <div className="eq-lbl">Your Overview will open with</div>
      <div className="v">{money(vestedValue(data, price, on))}</div>
      <div className="small">
        <span className="muted">Vested value at preferred</span>{" "}
        <span className="faint">
          · {company.preferred.round || "Preferred"} {money(price, 2)} per share
        </span>
      </div>
      <div className="ob-mini">
        {tiles.map((tile) => (
          <div key={tile.label}>
            <div className="eq-lbl">{tile.label}</div>
            <div className="v2">{tile.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
