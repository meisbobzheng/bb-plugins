import { useMemo, useRef, useState, type DragEvent } from "react";
import { compactMoney, count, money, shortDate } from "../../engine/format";
import { fullyDiluted, isOption, latestFmv, type Grant } from "../../engine/model";
import { holdings } from "../../engine/vesting";
import { useEquity } from "../context";
import { Term, TypeBadge } from "../kit";
import { CompanyDialog, ExerciseDialog, GrantDialog } from "./Editors";
import { VestBar } from "./Overview";

type Editing = { kind: "grant"; grant: Grant | null } | { kind: "exercise"; grant: Grant } | { kind: "company" } | null;

const IMPORT_PROMPT = "Import the grants in the attached document. Propose one upsert_grant per grant (and add_lot for any exercises or 83(b) elections it shows), using ids that don't collide with my existing grants.";

function ImportDrop() {
  const { ask } = useEquity();
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const take = (files: readonly File[]) => {
    if (files.length > 0) ask(IMPORT_PROMPT, { files, send: true });
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    take(Array.from(event.dataTransfer.files));
  };
  return (
    <div
      className={`eq-drop${over ? " over" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="ic">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M11.5 2.5H5.5a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V7z" />
          <path d="M11.5 2.5V7H16M10 14V9.5M8 11.5l2-2 2 2" />
        </svg>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>Import a grant document</b>
        <span className="small muted">Drop a grant agreement, option notice or Carta export. Your local claude reads it and proposes the grants for you to review in the assistant.</span>
      </div>
      <button type="button" className="eq-btn gh" onClick={() => picker.current?.click()}>
        Choose file
      </button>
      <input ref={picker} type="file" hidden accept=".pdf,.csv,.txt,.png,.jpg,.jpeg,.xlsx" onChange={(event) => take(Array.from(event.target.files ?? []))} />
    </div>
  );
}

function CompanyCard({ onEdit }: { onEdit: () => void }) {
  const { data } = useEquity();
  const company = data.company;
  const fmv = latestFmv(company);
  const shares = fullyDiluted(company);
  const preferences = company.series.reduce((sum, series) => sum + series.shares * series.issuePrice * series.multiple, 0);
  return (
    <div className="eq-card">
      <div className="eq-card-h">
        <div>
          <h3>Company and cap table</h3>
          <div className="small muted" style={{ marginTop: 2 }}>
            Drives the <Term id="waterfall">waterfall</Term> and your ownership.
          </div>
        </div>
        <button type="button" className="eq-btn gh sm" onClick={onEdit}>
          Edit
        </button>
      </div>
      <div className="eq-sum3" style={{ marginTop: 0 }}>
        <div>
          <div className="eq-lbl">Preferred</div>
          <div className="eq-mid">{company.preferred.price > 0 ? money(company.preferred.price, 2) : "Not set"}</div>
          <div className="xs faint">{[company.preferred.round, company.preferred.date && shortDate(company.preferred.date)].filter(Boolean).join(" · ") || "Add your last round"}</div>
        </div>
        <div>
          <div className="eq-lbl">
            <Term id="409a">409A</Term>
          </div>
          <div className="eq-mid">{fmv === null ? "Not set" : money(fmv.price, 2)}</div>
          <div className="xs faint">{fmv === null ? "Needed for exercise taxes" : `${shortDate(fmv.date)} · ${company.fmv.length} on record`}</div>
        </div>
        <div>
          <div className="eq-lbl">
            <Term id="fully-diluted">Fully diluted</Term>
          </div>
          <div className="eq-mid">{shares > 0 ? count(shares) : "Not set"}</div>
          <div className="xs faint">{company.series.length} preferred series · {compactMoney(preferences)} preferences</div>
        </div>
      </div>
      {company.series.length === 0 ? null : (
        <div className="eq-scroll-x">
          <table className="eq-tbl" style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Series</th>
                <th className="r">Shares</th>
                <th className="r">Issue price</th>
                <th className="r">Preference</th>
                <th>Terms</th>
              </tr>
            </thead>
            <tbody>
              {company.series.map((series) => (
                <tr key={series.id}>
                  <td className="strong">{series.name}</td>
                  <td className="r">{count(series.shares)}</td>
                  <td className="r">{money(series.issuePrice, 2)}</td>
                  <td className="r">{compactMoney(series.shares * series.issuePrice * series.multiple)}</td>
                  <td className="small muted">
                    {series.multiple}x {series.participating ? "participating" : "non-participating"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function GrantsView() {
  const { data, on, save } = useEquity();
  const [editing, setEditing] = useState<Editing>(null);
  const positions = useMemo(() => holdings(data, on), [data, on]);
  const close = () => setEditing(null);
  return (
    <>
      <div className="eq-card">
        <div className="eq-card-h">
          <div>
            <h3>Your grants</h3>
            <div className="small muted" style={{ marginTop: 2 }}>
              {positions.length === 0 ? "Nothing yet. Add a grant or import a document." : `${positions.length} grant${positions.length === 1 ? "" : "s"} · ${count(positions.reduce((sum, entry) => sum + entry.grant.shares, 0))} shares granted`}
            </div>
          </div>
          <button type="button" className="eq-btn pri sm" onClick={() => setEditing({ kind: "grant", grant: null })}>
            Add grant
          </button>
        </div>
        {positions.length === 0 ? null : (
          <div className="eq-scroll-x">
            <table className="eq-tbl">
              <thead>
                <tr>
                  <th>Grant</th>
                  <th>Granted</th>
                  <th className="r">Shares</th>
                  <th className="r">Strike</th>
                  <th style={{ minWidth: 120 }}>Vested</th>
                  <th className="r">Exercised</th>
                  <th className="r">Vested, unexercised</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {positions.map((entry) => {
                  const { grant } = entry;
                  const election = grant.lots.find((lot) => lot.election83b !== null)?.election83b;
                  return (
                    <tr key={grant.id} className="click" onClick={() => setEditing({ kind: "grant", grant })}>
                      <td>
                        <span className="eq-gid">{grant.id}</span>
                        <TypeBadge type={grant.type} />
                        {grant.label === "" ? null : <div className="sub">{grant.label}</div>}
                        {grant.doubleTrigger ? <span className="eq-tag">Double-trigger</span> : null}
                        {election === undefined ? null : <span className="eq-tag">83(b) filed {election}</span>}
                      </td>
                      <td>{shortDate(grant.grantDate)}</td>
                      <td className="r">{count(grant.shares)}</td>
                      <td className="r">{grant.type === "RSU" ? "—" : money(grant.strike, 2)}</td>
                      <td>
                        <div className="small" style={{ display: "flex", justifyContent: "space-between" }}>
                          <span>{count(entry.vested)}</span>
                          <span className="faint">{Math.round((entry.vested / grant.shares) * 100)}%</span>
                        </div>
                        <VestBar owned={entry.owned} vested={entry.vested} shares={grant.shares} />
                      </td>
                      <td className="r">{grant.type === "RSU" ? "—" : count(entry.owned)}</td>
                      <td className="r">{isOption(grant.type) ? <span className={entry.vestedOptions > 0 ? "strong" : "faint"}>{count(entry.vestedOptions)}</span> : <span className="faint">n/a</span>}</td>
                      <td className="r">
                        {grant.type === "RSU" || entry.owned >= grant.shares ? null : (
                          <button
                            type="button"
                            className="eq-btn gh sm"
                            onClick={(event) => {
                              event.stopPropagation();
                              setEditing({ kind: "exercise", grant });
                            }}
                          >
                            {grant.type === "RSA" ? "Record purchase" : "Record exercise"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <ImportDrop />
      <CompanyCard onEdit={() => setEditing({ kind: "company" })} />
      {editing?.kind === "grant" ? <GrantDialog key={editing.grant?.id ?? "new"} data={data} grant={editing.grant} on={on} open onClose={close} save={save} /> : null}
      {editing?.kind === "exercise" ? <ExerciseDialog key={editing.grant.id} data={data} grant={editing.grant} on={on} open onClose={close} save={save} /> : null}
      {editing?.kind === "company" ? <CompanyDialog data={data} open onClose={close} save={save} /> : null}
    </>
  );
}
