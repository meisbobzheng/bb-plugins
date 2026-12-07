import { useId, useState, type FormEvent } from "react";
import { isIsoDay, laterOf } from "../../engine/dates";
import { money, parseAmount, percent, shortDate } from "../../engine/format";
import { MARK_KINDS, type Mark, type MarkKind, type PricePoint } from "../../engine/model";
import { useEquity } from "../context";
import { PriceChart } from "../charts";
import { Dot, MARK_KIND_LABEL, Term, sourceColor } from "../kit";

const SOURCES = ["Hiive", "Forge", "EquityZen", "Caplight", "Company tender"];

const fmvOn = (fmv: readonly PricePoint[], date: string) =>
  fmv.reduce<PricePoint | null>((best, point) => (point.date <= date && (best === null || point.date > best.date) ? point : best), null);

function usePremium() {
  const preferred = useEquity().data.company.preferred.price;
  return (price: number) => (preferred > 0 ? percent(price / preferred - 1) : null);
}

function AskButton() {
  const { data, ask } = useEquity();
  const name = data.company.name.trim();
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      {name === "" ? <span className="faint xs">Set your company name to search for quotes</span> : null}
      <button
        type="button"
        className="eq-btn pri"
        disabled={name === ""}
        onClick={() => ask(`Find recent secondary market prices, bids, asks or tender offers for ${name} common stock and propose them as quotes. Cite each source.`, { send: true })}
      >
        Ask claude to find recent quotes
      </button>
    </span>
  );
}

function Readout({ mark }: { mark: Mark }) {
  const { data } = useEquity();
  const premium = usePremium()(mark.price);
  const fmv = fmvOn(data.company.fmv, mark.date);
  return (
    <div className="eq-readout" aria-live="polite">
      <span className="faint">{shortDate(mark.date)}</span>
      <span>
        <i style={{ background: sourceColor(mark.source) }} />
        {mark.source} {mark.kind} <b>{money(mark.price, 2)}</b>
      </span>
      <span>
        <i style={{ background: "var(--eq-ac)" }} />
        409A <b>{fmv === null ? "—" : money(fmv.price, 2)}</b>
      </span>
      {premium === null ? null : <span className="faint">{premium} vs preferred</span>}
    </div>
  );
}

function Marks({ latest }: { latest: Mark }) {
  const { data, on } = useEquity();
  const premium = usePremium()(latest.price);
  const [hover, setHover] = useState<Mark | null>(null);
  const from = [...data.marks, ...data.company.fmv].reduce((first, point) => (point.date < first ? point.date : first), on);
  const sources = [...new Set(data.marks.map((mark) => mark.source))];
  return (
    <div className="eq-card">
      <div className="eq-card-h">
        <div>
          <h3>Secondary marks</h3>
          <div className="muted small" style={{ marginTop: 2 }}>
            Latest {latest.source} {latest.kind} {money(latest.price, 2)}, {shortDate(latest.date)}
            {premium === null ? null : ` · ${premium} vs preferred`}
          </div>
        </div>
      </div>
      <Readout mark={hover ?? latest} />
      <PriceChart fmv={data.company.fmv} marks={data.marks} preferred={data.company.preferred.price} from={from} to={laterOf(on, latest.date)} height={200} variant="dots" onHover={setHover} />
      <div className="eq-legend">
        {sources.map((source) => (
          <span key={source}>
            <Dot color={sourceColor(source)} />
            {source}
          </span>
        ))}
        <span>
          <i className="eq-sw" style={{ background: "var(--eq-ac)" }} />
          409A
        </span>
        <span>
          <i className="eq-sw" style={{ background: "repeating-linear-gradient(90deg, var(--eq-tx2) 0 4px, transparent 4px 7px)" }} />
          Preferred
        </span>
      </div>
    </div>
  );
}

function Note({ note }: { note: string | null }) {
  if (note === null || note === "") return <span className="faint">—</span>;
  const style = { display: "inline-block", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", verticalAlign: "bottom" } as const;
  return note.startsWith("http") ? (
    <a href={note.split(/\s/)[0]} target="_blank" rel="noreferrer" title={note} className="eq-link" style={{ ...style, marginTop: 0 }}>
      {note}
    </a>
  ) : (
    <span className="muted" title={note} style={style}>
      {note}
    </span>
  );
}

function QuoteTable() {
  const { data, save } = useEquity();
  const premium = usePremium();
  const rows =[...data.marks].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="eq-scroll-x" style={{ marginTop: 4 }}>
      <table className="eq-tbl">
        <thead>
          <tr>
            <th>Date</th>
            <th>Source</th>
            <th>Kind</th>
            <th className="r">Price</th>
            <th className="r">vs Preferred</th>
            <th>Note</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {rows.map((mark) => (
            <tr key={mark.id}>
              <td>{shortDate(mark.date)}</td>
              <td>
                <span className="eq-src">
                  <Dot color={sourceColor(mark.source)} />
                  {mark.source}
                </span>
              </td>
              <td className="muted">{MARK_KIND_LABEL[mark.kind]}</td>
              <td className="r strong">{money(mark.price, 2)}</td>
              <td className="r muted">{premium(mark.price) ?? "—"}</td>
              <td>
                <Note note={mark.note} />
              </td>
              <td className="r">
                <button type="button" className="eq-icon-btn" aria-label={`Remove ${mark.source} ${mark.kind} from ${shortDate(mark.date)}`} title="Remove" onClick={() => void save({ ...data, marks: data.marks.filter((other) => other.id !== mark.id) })}>
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QuoteForm() {
  const { data, on, save } = useEquity();
  const list = useId();
  const [date, setDate] = useState(on);
  const [source, setSource] = useState("");
  const [kind, setKind] = useState<MarkKind>("bid");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const amount = parseAmount(price);
  const bad = { date: !isIsoDay(date), source: source.trim() === "", price: amount === null || amount <= 0 };
  const error = bad.date ? "Enter a valid date." : bad.source ? "Enter where the quote came from." : bad.price ? "Enter a price above $0." : null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (error !== null || amount === null) return;
    const mark: Mark = { id: `mark-${Date.now().toString(36)}`, date, price: amount, source: source.trim(), kind, note: note.trim() || null };
    await save({ ...data, marks: [...data.marks, mark].sort((a, b) => a.date.localeCompare(b.date)) });
    setPrice("");
    setNote("");
    setTried(false);
  };
  return (
    <>
      <form className="eq-form" onSubmit={(event) => void submit(event)} aria-label="Add quote" noValidate>
        <input className="eq-input" type="date" aria-label="Date" aria-invalid={tried && bad.date} value={date} onChange={(event) => setDate(event.target.value)} />
        <input className="eq-input" list={list} placeholder="Source" aria-label="Source" aria-invalid={tried && bad.source} value={source} onChange={(event) => setSource(event.target.value)} />
        <datalist id={list}>
          {SOURCES.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <select className="eq-input" aria-label="Kind" value={kind} onChange={(event) => setKind(MARK_KINDS.find((k) => k === event.target.value) ?? "bid")}>
          {MARK_KINDS.map((k) => (
            <option key={k} value={k}>
              {MARK_KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <input className="eq-input" inputMode="decimal" placeholder="Price" aria-label="Price per share" aria-invalid={tried && bad.price} value={price} onChange={(event) => setPrice(event.target.value)} />
        <input className="eq-input" placeholder="Note (optional)" aria-label="Note" value={note} onChange={(event) => setNote(event.target.value)} />
        <button type="submit" className="eq-btn gh">
          Add quote
        </button>
      </form>
      {tried && error !== null ? (
        <div className="eq-error" role="alert" style={{ marginTop: 6 }}>
          {error}
        </div>
      ) : null}
    </>
  );
}

function Empty() {
  return (
    <div className="eq-card">
      <div className="eq-empty" style={{ paddingBottom: 20 }}>
        <h2>No secondary prices yet</h2>
        <p>
          Private shares trade on <Term id="secondary">secondary markets</Term> like Hiive and Forge, and companies sometimes buy them back in a <Term id="tender">tender offer</Term>. These prices say more about what common is worth today than the 409A, but most sales need company approval and are subject to a <Term id="rofr">right of first refusal</Term>.
        </p>
        <AskButton />
      </div>
      <QuoteForm />
    </div>
  );
}

export function SecondaryView() {
  const { mark } = useEquity();
  if (mark === null) {
    return (
      <div className="eq-view">
        <Empty />
      </div>
    );
  }
  return (
    <div className="eq-view">
      <Marks latest={mark} />
      <div className="eq-card">
        <div className="eq-card-h">
          <h3>Quotes</h3>
          <AskButton />
        </div>
        <QuoteTable />
        <QuoteForm />
      </div>
    </div>
  );
}
