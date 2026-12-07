import { useCallback, useEffect, useMemo, useState } from "react";
import { useBbNavigate, type PluginNavPanelProps } from "@get-bb/plugin-sdk/app";
import { today } from "../engine/dates";
import { compactMoney, money, monthYear } from "../engine/format";
import { fullyDiluted, latestFmv, latestMark, type EquityData } from "../engine/model";
import { alerts } from "../engine/timeline";
import { AssistantPanel, type AskRequest } from "./Assistant";
import { EquityContext, TABS, type AskOptions, type Basis, type EquityContextValue, type Tab } from "./context";
import { Seg, Spinner } from "./kit";
import { useEquityData } from "./state";
import { GrantsView } from "./views/Grants";
import { LearnView } from "./views/Learn";
import { OverviewView } from "./views/Overview";
import { ScenariosView } from "./views/Scenarios";
import { SecondaryView } from "./views/Secondary";
import { TaxesView } from "./views/Taxes";
import { TimelineView } from "./views/Timeline";
import "./equity.css";

const VIEWS: Record<Tab, () => React.ReactNode> = {
  overview: OverviewView,
  grants: GrantsView,
  scenarios: ScenariosView,
  taxes: TaxesView,
  timeline: TimelineView,
  secondary: SecondaryView,
  learn: LearnView,
};

export function Logo() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <rect width="16" height="16" rx="5" fill="#22c55e" opacity=".16" />
      <path d="M3.5 11 6.5 7.5 9 9.5 12.5 5" stroke="#4ade80" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Welcome({ onDemo, onFresh, onAsk }: { onDemo: () => void; onFresh: () => void; onAsk: () => void }) {
  return (
    <div className="eq-empty">
      <Logo />
      <h2>Make sense of your startup equity</h2>
      <p>
        Add your grants to see what they're worth at the preferred, 409A and secondary prices, run exit scenarios through the preference waterfall, plan ISO exercises around AMT, and keep track of holding periods. Everything stays on this
        machine, encrypted with a key in your macOS Keychain.
      </p>
      <div className="eq-acts" style={{ justifyContent: "center" }}>
        <button type="button" className="eq-btn pri" onClick={onFresh}>
          Add my grants
        </button>
        <button type="button" className="eq-btn gh" onClick={onAsk}>
          Import a grant document
        </button>
        <button type="button" className="eq-btn gh" onClick={onDemo}>
          Explore with demo data
        </button>
      </div>
    </div>
  );
}

function Header({ data, basis, setBasis, demoReset }: { data: EquityData; basis: Basis; setBasis: (basis: Basis) => void; demoReset: () => void }) {
  const fmv = latestFmv(data.company);
  const mark = latestMark(data.marks);
  const options: { id: Basis; label: React.ReactNode }[] = [{ id: "preferred", label: <>Preferred<b>{money(data.company.preferred.price, 2)}</b></> }];
  if (fmv !== null) options.push({ id: "fmv", label: <>409A<b>{money(fmv.price, 2)}</b></> });
  if (mark !== null) options.push({ id: "secondary", label: <>Secondary<b>{money(mark.price, 2)}</b></> });
  const shares = fullyDiluted(data.company);
  const sub = [data.company.preferred.round && data.company.preferred.date ? `${data.company.preferred.round}, ${monthYear(data.company.preferred.date)}` : null, shares > 0 ? `${compactMoney(shares).slice(1)} fully diluted shares` : null]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <div className="eq-head">
      <div>
        <h1>
          {data.company.name || "Your company"}
          {data.demo ? (
            <button type="button" className="eq-badge" title="Clear the demo and start with your own grants" onClick={demoReset}>
              Demo data · clear
            </button>
          ) : null}
        </h1>
        {sub === "" ? null : <div className="sub">{sub}</div>}
      </div>
      <Seg label="Value basis" value={basis} options={options} onChange={setBasis} />
    </div>
  );
}

const tabOf = (subPath: string): Tab => TABS.find((item) => item.id === decodeURIComponent(subPath.split("/")[0] ?? ""))?.id ?? "overview";

export function EquityPage({ subPath }: PluginNavPanelProps) {
  const state = useEquityData();
  const navigate = useBbNavigate();
  const [tab, setTab] = useState<Tab>(() => tabOf(subPath));
  useEffect(() => setTab(tabOf(subPath)), [subPath]);
  const [focus, setFocus] = useState<string | null>(null);
  const [basis, setBasis] = useState<Basis>("preferred");
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<AskRequest | null>(null);
  const on = today();

  const ask = useCallback((prompt: string, options: AskOptions = {}) => {
    setOpen(true);
    setRequest({ nonce: Date.now() + Math.random(), prompt, files: options.files ?? [], send: options.send ?? false });
  }, []);
  const goTo = useCallback(
    (next: Tab, term?: string) => {
      setTab(next);
      setFocus(term ?? null);
      navigate.toPluginPanel("equity", { subPath: next === "overview" ? "" : next });
    },
    [navigate],
  );

  const value = useMemo<EquityContextValue | null>(() => {
    if (state.data === null) return null;
    const fmv = latestFmv(state.data.company);
    const mark = latestMark(state.data.marks);
    const effective: Basis = basis === "fmv" && fmv === null ? "preferred" : basis === "secondary" && mark === null ? "preferred" : basis;
    const basisPrice = effective === "fmv" ? (fmv?.price ?? 0) : effective === "secondary" ? (mark?.price ?? 0) : state.data.company.preferred.price;
    return { data: state.data, on, basis: effective, setBasis, basisPrice, fmv, mark, save: state.save, apply: (changes) => state.apply(changes), goTo, focus, ask };
  }, [state, on, basis, goTo, focus, ask]);

  const alertCount = useMemo(() => (state.data === null ? 0 : alerts(state.data, on).length), [state.data, on]);

  if (!state.loaded) {
    return (
      <div className="eq">
        <div className="eq-empty" style={{ margin: "auto" }}>
          <Spinner />
        </div>
      </div>
    );
  }

  const panel = open ? <AssistantPanel context={TABS.find((item) => item.id === tab)?.label ?? ""} request={request} onApply={(changes, messageId) => state.apply(changes, messageId)} onClose={() => setOpen(false)} /> : null;

  if (value === null) {
    return (
      <div className="eq">
        <main className="eq-main">
          <div className="eq-inner">
            {state.error === null ? (
              <Welcome
                onDemo={() => void state.reset("demo")}
                onFresh={() => void state.reset("empty").then(() => goTo("grants"))}
                onAsk={() => ask("Import the grant terms from the attached document.", {})}
              />
            ) : (
              <div className="eq-callout" role="alert">
                <div>
                  <b>Equity data is locked</b>
                  <p className="small muted">{state.error}</p>
                  <p className="small muted" style={{ marginTop: 6 }}>Nothing was overwritten. Restore the Keychain item, or reset to start over.</p>
                </div>
              </div>
            )}
          </div>
        </main>
        {panel}
      </div>
    );
  }

  const View = VIEWS[tab];
  return (
    <EquityContext.Provider value={value}>
      <div className="eq">
        <main className="eq-main">
          <div className="eq-inner">
            <div className="eq-top">
              <div className="eq-brand">
                <Logo />
                Equity
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="eq-hint">
                  Agents can run <code>equity_scenario</code> from any thread
                </span>
                {open ? null : (
                  <button type="button" className="eq-btn gh sm" onClick={() => setOpen(true)}>
                    Ask the assistant
                  </button>
                )}
              </div>
            </div>
            <Header data={value.data} basis={value.basis} setBasis={setBasis} demoReset={() => void state.reset("empty").then(() => goTo("grants"))} />
            <nav className="eq-tabs" aria-label="Equity sections">
              {TABS.map((item) => (
                <button key={item.id} type="button" className={item.id === tab ? "on" : ""} aria-current={item.id === tab ? "page" : undefined} onClick={() => goTo(item.id)}>
                  {item.label}
                  {item.id === "timeline" && alertCount > 0 ? <span className="count" aria-label={`${alertCount} alerts`}>{alertCount}</span> : null}
                </button>
              ))}
            </nav>
            <section className="eq-view">
              <View />
            </section>
          </div>
        </main>
        {panel}
      </div>
    </EquityContext.Provider>
  );
}
