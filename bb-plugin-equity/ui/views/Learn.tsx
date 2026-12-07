import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { GLOSSARY_CATEGORIES, glossaryEntry, searchGlossary, type GlossaryCategory, type GlossaryEntry } from "../../engine/glossary";
import { count, money, shortDate } from "../../engine/format";
import { isOption, type EquityData, type GrantType, type Mark, type PricePoint } from "../../engine/model";
import { amtFreeIsos, vestedIsoOptions } from "../../engine/scenarios";
import { useEquity } from "../context";

const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? "" : "s"}`;

function personalize(data: EquityData, on: string, fmv: PricePoint | null, mark: Mark | null): Partial<Record<string, string>> {
  const shares = (type: GrantType) => {
    const grants = data.grants.filter((grant) => grant.type === type);
    const total = grants.reduce((sum, grant) => sum + grant.shares, 0);
    return total > 0 ? `${count(total)} ${type} shares across ${plural(grants.length, "grant")}` : undefined;
  };
  const elected = data.grants.flatMap((grant) => grant.lots.flatMap((lot) => (lot.election83b === null ? [] : [lot.election83b])));
  const windows = data.grants.filter((grant) => isOption(grant.type)).map((grant) => grant.exerciseWindowDays);
  const preferred = data.company.preferred.price;
  return {
    iso: shares("ISO"),
    nso: shares("NSO"),
    rsu: shares("RSU"),
    rsa: shares("RSA"),
    "409a": fmv === null ? undefined : `Latest 409A is ${money(fmv.price, 2)} per share, set ${shortDate(fmv.date)}`,
    "preferred-vs-common": fmv === null || preferred <= 0 ? undefined : `Preferred ${money(preferred, 2)} vs common at ${money(fmv.price, 2)}, ${Math.round((fmv.price / preferred) * 100)}% of preferred`,
    amt: fmv === null || vestedIsoOptions(data, on) === 0 ? undefined : `About ${count(amtFreeIsos(data, on))} ISOs could be exercised this year with $0 AMT`,
    "83b": elected.length === 0 ? undefined : `${plural(elected.length, "lot")} with an 83(b) election, the latest filed ${shortDate(elected.reduce((a, b) => (a > b ? a : b)))}`,
    ptep: windows.length === 0 ? undefined : `Your shortest window is ${Math.min(...windows)} days after you leave`,
    secondary: mark === null ? undefined : `Latest ${mark.source} ${mark.kind} at ${money(mark.price, 2)} on ${shortDate(mark.date)}`,
  };
}

function TermCard({ entry, flash, yours, onJump, register }: { entry: GlossaryEntry; flash: boolean; yours: string | undefined; onJump: (id: string) => void; register: (id: string, element: HTMLElement) => () => void }) {
  const { ask } = useEquity();
  const related = entry.related.flatMap((id) => {
    const other = glossaryEntry(id);
    return other === null ? [] : [other];
  });
  return (
    <article id={`term-${entry.id}`} className={`eq-card eq-term${flash ? " flash" : ""}`} ref={(element) => (element === null ? undefined : register(entry.id, element))}>
      <h3>
        {entry.term}
        {entry.expansion === null ? null : <small>{entry.expansion}</small>}
      </h3>
      <p className="muted" style={{ marginTop: 8 }}>
        {entry.meaning}
      </p>
      <div className="why">
        <b>Why it matters</b>
        {entry.why}
      </div>
      {yours === undefined ? null : (
        <div className="small" style={{ marginTop: 10 }}>
          <span className="eq-st ok" style={{ marginRight: 8 }}>
            In your plan
          </span>
          {yours}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 10 }}>
        <div className="xs faint">
          {related.length === 0 ? null : "Related: "}
          {related.map((other) => (
            <button key={other.id} type="button" className="eq-tag" onClick={() => onJump(other.id)}>
              {other.term}
            </button>
          ))}
        </div>
        <button type="button" className="eq-btn gh sm" onClick={() => ask(`Explain ${entry.term}${entry.expansion ? ` (${entry.expansion})` : ""} and how it applies to my equity.`, { send: true })}>
          Ask about this
        </button>
      </div>
    </article>
  );
}

function Header({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  const { ask } = useEquity();
  const [question, setQuestion] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (question.trim() === "") return;
    ask(question.trim(), { send: true });
    setQuestion("");
  };
  return (
    <div className="eq-card">
      <h3 style={{ fontSize: 16 }}>Learn the vocabulary</h3>
      <p className="muted small" style={{ marginTop: 4 }}>
        Every acronym and term in your equity paperwork: what it means, and why it matters for your money.
      </p>
      <div className="eq-form" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" }}>
        <input className="eq-input" type="search" placeholder="Search terms, like AMT or 83(b)" aria-label="Search the glossary" value={query} onChange={(event) => onQuery(event.target.value)} />
        <form style={{ display: "flex", gap: 8 }} onSubmit={submit}>
          <input className="eq-input" placeholder="Ask a question in your own words" aria-label="Question for the assistant" value={question} onChange={(event) => setQuestion(event.target.value)} />
          <button type="submit" className="eq-btn gh" disabled={question.trim() === ""}>
            Ask the assistant
          </button>
        </form>
      </div>
    </div>
  );
}

export function LearnView() {
  const { data, on, fmv, mark, focus, ask } = useEquity();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<GlossaryCategory | null>(null);
  const [flash, setFlash] = useState<{ id: string } | null>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const yours = useMemo(() => personalize(data, on, fmv, mark), [data, on, fmv, mark]);
  const results = useMemo(() => searchGlossary(query), [query]);
  const groups = GLOSSARY_CATEGORIES.map((category) => ({ category, entries: results.filter((entry) => entry.category === category) }));
  const register = (key: string, element: HTMLElement) => {
    nodes.current.set(key, element);
    return () => void nodes.current.delete(key);
  };
  const scrollTo = (key: string) => nodes.current.get(key)?.scrollIntoView({ block: "start", behavior: "smooth" });
  const jump = (id: string) => {
    setQuery("");
    setFlash({ id });
  };

  useEffect(() => {
    if (flash === null) return;
    scrollTo(flash.id);
    const timer = setTimeout(() => setFlash(null), 1300);
    return () => clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (focus !== null) jump(focus);
  }, [focus]);

  return (
    <div className="eq-view">
      <Header query={query} onQuery={setQuery} />
      <div className="eq-learn">
        <nav className="eq-learn-nav" aria-label="Glossary categories">
          {groups.map(({ category, entries }) => (
            <button
              key={category}
              type="button"
              className={active === category ? "on" : ""}
              disabled={entries.length === 0}
              onClick={() => {
                setActive(category);
                scrollTo(category);
              }}
            >
              {category}
              <span className="faint">{entries.length}</span>
            </button>
          ))}
        </nav>
        <div className="eq-view">
          {results.length === 0 ? (
            <div className="eq-card eq-empty" style={{ padding: "40px 20px" }}>
              <p>No terms match “{query}”.</p>
              <button type="button" className="eq-btn pri" onClick={() => ask(`What does "${query.trim()}" mean for startup equity, and does it apply to me?`, { send: true })}>
                Ask the assistant
              </button>
            </div>
          ) : (
            groups
              .filter(({ entries }) => entries.length > 0)
              .map(({ category, entries }) => (
                <section key={category} className="eq-view" aria-label={category}>
                  <h2 className="eq-learn-cat" ref={(element) => (element === null ? undefined : register(category, element))}>
                    {category}
                  </h2>
                  {entries.map((entry) => (
                    <TermCard key={entry.id} entry={entry} flash={flash?.id === entry.id} yours={yours[entry.id]} onJump={jump} register={register} />
                  ))}
                </section>
              ))
          )}
        </div>
      </div>
    </div>
  );
}
