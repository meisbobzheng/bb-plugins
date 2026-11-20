import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBbNavigate, type PluginNavPanelProps } from "@get-bb/plugin-sdk/app";
import { NETWORK_PATH } from "../../constants";
import { NETWORK } from "../../network/catalog";
import { commonPrefix, following, panesAt, participantsOf, pathLength, pathsOf, type Pane as FlowPane } from "../../network/flows";
import { expansionFor, groupsToDepth, isGroup, topologyOf, viewOf } from "../../network/graph";
import { layoutOf } from "../../network/layout";
import { diagramFromSubPath } from "../AtlasPage";
import { errorText } from "../useSnapshot";
import { Ladder, UeStateCard } from "./Ladder";
import type { NetTarget } from "./NetStage";
import { NetTooltip } from "./NetTooltip";
import { Pane } from "./Pane";
import { FlowLibrary, FlowHeader, NodeDoc } from "./Sidebar";
import { useNetwork } from "./useNetwork";
import "../atlas.css";
import "./network.css";

const topology = topologyOf(NETWORK);
const STEP_MS = 2100;
const MAX_PANES = 6;
const DEPTHS = [
  { label: "1", level: 0 },
  { label: "2", level: 1 },
  { label: "3", level: 2 },
  { label: "All", level: 9 },
] as const;

const EXAMPLES = ["E2E happy path for SMS over NAS registration and delivery", "VoNR call setup over 5G with EPS fallback", "5G to 4G idle mode mobility over N26"];

interface Hover {
  target: NetTarget;
  point: { x: number; y: number };
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

export function NetworkPage({ subPath }: PluginNavPanelProps) {
  const navigate = useBbNavigate();
  const { state, saved, flows, error, rpc } = useNetwork();
  const flowId = diagramFromSubPath(subPath);
  const flow = flowId === "" ? undefined : flows.get(flowId);

  const [expanded, setExpanded] = useState<Set<string>>(() => (flow === undefined ? groupsToDepth(topology, 1) : expansionFor(topology, participantsOf(pathsOf(flow)))));
  const [involvedOnly, setInvolvedOnly] = useState(true);
  const [t, setT] = useState(0);
  const [run, setRun] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [follow, setFollow] = useState<string | null>(null);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [selection, setSelection] = useState<NetTarget | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const waiting = useRef(new Set<string>());

  const allPaths = useMemo(() => (flow === undefined ? [] : pathsOf(flow)), [flow]);
  const paths = useMemo(() => following(allPaths, follow), [allPaths, follow]);
  const total = pathLength(paths);
  const panes = useMemo(() => panesAt(paths, t).slice(0, MAX_PANES), [paths, t]);
  const participants = useMemo(() => participantsOf(paths), [paths]);
  const active = paths.find(({ id }) => id === activePath) ?? panes[0]?.paths[0] ?? paths[0];

  const open = useCallback((id: string | null) => navigate.toPluginPanel(NETWORK_PATH, { subPath: id ?? "" }), [navigate]);

  useEffect(() => {
    setT(0);
    setFollow(null);
    setActivePath(null);
    setSelection(null);
    setPlaying(flow !== undefined);
    if (flow === undefined) return;
    const next = expansionFor(topology, participantsOf(pathsOf(flow)));
    setExpanded((current) => (sameSet(current, next) ? current : next));
  }, [flow?.id]);

  useEffect(() => {
    for (const job of state?.jobs ?? []) {
      if (!waiting.current.has(job.id) || job.status === "running") continue;
      waiting.current.delete(job.id);
      if (job.status === "done" && job.flowId !== null) open(job.flowId);
      else setNotice(job.error ?? "The flow couldn't be generated.");
    }
  }, [state?.jobs, open]);

  const keep = flow !== undefined && involvedOnly ? participants : null;
  const selected = useMemo(() => (selection?.kind === "node" ? [selection.id] : []), [selection]);
  const view = useMemo(() => viewOf(topology, expanded, keep), [expanded, keep]);
  const layout = useMemo(() => layoutOf(topology, view, expanded), [view, expanded]);

  const go = useCallback(
    (next: number) => {
      setT(Math.max(0, Math.min(total - 1, next)));
      setRun((value) => value + 1);
    },
    [total],
  );

  const stepBy = useCallback(
    (delta: number) => {
      setPlaying(false);
      setT((current) => Math.max(0, Math.min(total - 1, current + delta)));
      setRun((value) => value + 1);
    },
    [total],
  );

  useEffect(() => {
    if (!playing || flow === undefined) return;
    if (t >= total - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => go(t + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, t, total, go, flow]);

  const expand = (id: string) => setExpanded((current) => new Set([...current, id]));

  const collapse = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      const drop = (group: string) => {
        next.delete(group);
        for (const child of topology.children.get(group) ?? []) drop(child);
      };
      drop(id);
      return next;
    });

  const events = {
    hover: (target: NetTarget | null, point: { x: number; y: number }) => setHover(target === null ? null : { target, point }),
    activate: (target: NetTarget) => {
      if (target.kind === "node" && isGroup(topology, target.id)) return expand(target.id);
      setSelection(target);
    },
    collapse,
    background: () => setSelection(null),
  };

  const generate = async (text: string) => {
    if (text.trim().length < 3 || submitting) return;
    setSubmitting(true);
    setNotice(null);
    try {
      const job = await rpc.call("generateFlow", { prompt: text.trim() });
      waiting.current.add(job.id);
      setPrompt("");
    } catch (cause) {
      setNotice(errorText(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const fork = async (at: string, text: string) => {
    if (flow === undefined) return;
    const job = await rpc.call("forkFlow", { flowId: flow.id, at, prompt: text.trim() });
    waiting.current.add(job.id);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const element = event.target instanceof HTMLElement ? event.target : null;
      if (element?.closest("input, textarea, select, [contenteditable]") != null || event.metaKey || event.ctrlKey || event.altKey) return;
      if (flow !== undefined && event.key === "ArrowRight") (event.preventDefault(), stepBy(1));
      else if (flow !== undefined && event.key === "ArrowLeft") (event.preventDefault(), stepBy(-1));
      else if (flow !== undefined && event.key === " ") (event.preventDefault(), setPlaying(t >= total - 1 ? (go(0), true) : !playing));
      else if (event.key === "Escape") {
        if (selection !== null) setSelection(null);
        else if (follow !== null) setFollow(null);
        else if (flow !== undefined) open(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flow, t, total, playing, selection, follow, go, stepBy, open]);

  const depth = DEPTHS.find(({ level }) => sameSet(groupsToDepth(topology, level), expanded))?.label ?? null;
  const shared = commonPrefix(paths);
  const branchLabel = (pane: FlowPane) => {
    const path = pane.paths[0];
    const skip = shared === "" ? 0 : shared.split(".").length;
    return path === undefined ? "" : path.labels.slice(skip).join(" › ") || path.labels.join(" › ");
  };
  const followId = (pane: FlowPane) => commonPrefix(pane.paths);
  const activeIndex = active === undefined ? 0 : Math.min(t, active.steps.length - 1);
  const activeStep = active?.steps[activeIndex]?.step;
  const ladderParticipants = topology.order.filter((id) => paths.some(({ steps }) => steps.some(({ step }) => step.from === id || step.to === id)));

  return (
    <div className="atlas-root net-root flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <h1 className="mr-1 text-sm font-semibold">3GPP Network</h1>
        <form
          className="flex min-w-[260px] flex-1 items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void generate(prompt);
          }}
        >
          <input
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            aria-label="Describe a flow"
            placeholder={`Describe a scenario, e.g. "${EXAMPLES[0]}"`}
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 text-xs"
          />
          <button type="submit" disabled={submitting || prompt.trim().length < 3} className="h-8 shrink-0 rounded-md bg-foreground px-3 text-xs font-medium text-background disabled:opacity-50">
            ✦ Generate flow
          </button>
        </form>
        <div role="group" aria-label="Depth" className="inline-flex items-center rounded-lg border border-border bg-secondary p-0.5 text-xs">
          <span className="px-1.5 text-muted-foreground">Depth</span>
          {DEPTHS.map(({ label, level }) => (
            <button
              key={label}
              type="button"
              aria-pressed={depth === label}
              onClick={() => setExpanded(groupsToDepth(topology, level))}
              className={`rounded-md px-2 py-0.5 ${depth === label ? "bg-background font-semibold text-foreground shadow-xs" : "text-muted-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          aria-label="Flow"
          value={flow?.id ?? ""}
          onChange={(event) => open(event.target.value === "" ? null : event.target.value)}
          className="h-8 max-w-[240px] rounded-md border border-border bg-secondary px-2 text-xs text-secondary-foreground"
        >
          <option value="">Choose a flow…</option>
          <optgroup label="Common flows">
            {[...flows.values()]
              .filter(({ prompt: asked }) => asked === undefined)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
          </optgroup>
          {saved.length > 0 && (
            <optgroup label="Your flows">
              {saved.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {flow !== undefined && (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={involvedOnly} onChange={(event) => setInvolvedOnly(event.target.checked)} />
            Involved only
          </label>
        )}
      </div>

      {(notice !== null || error !== null) && (
        <div className="flex items-center gap-2 border-b border-border bg-destructive/5 px-4 py-1.5 text-xs text-destructive-text">
          <span className="min-w-0 flex-1">{notice ?? error}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 lg:flex-row lg:overflow-hidden">
        <div className="relative flex min-h-[420px] min-w-0 flex-col lg:min-h-0 lg:flex-1">
          <div className={`net-panes grid min-h-0 flex-1 gap-2 net-panes-${Math.min(panes.length || 1, MAX_PANES)}`}>
            {(panes.length === 0 ? [null] : panes).map((pane, index) => {
              const path = pane?.paths[0];
              const step = pane === null || path === undefined ? null : (path.steps[pane.index]?.step ?? null);
              const isActive = pane !== null && active !== undefined && pane.paths.includes(active);
              return (
                <div
                  key={index}
                  className={`net-pane relative min-h-[220px] overflow-hidden rounded-lg border bg-[var(--surface-recessed,var(--background))] ${isActive && panes.length > 1 ? "border-primary" : "border-border"}`}
                  onMouseDown={() => path !== undefined && setActivePath(path.id)}
                >
                  <Pane
                    topology={topology}
                    view={view}
                    layout={layout}
                    step={step}
                    run={run}
                    selected={selected}
                    events={events}
                    fitKey={`${panes.length}`}
                  />
                  {pane !== null && panes.length > 1 && (
                    <div className="absolute left-2 top-2 z-[2] flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-md border border-border bg-popover/95 px-2 py-1 text-[11px] shadow-sm">
                      <span className="truncate font-semibold">{branchLabel(pane)}</span>
                      {pane.ended && <span className="text-muted-foreground">· ended</span>}
                      <button type="button" onClick={() => setFollow(followId(pane))} className="shrink-0 rounded border border-border px-1.5 hover:bg-accent">
                        Follow
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {hover !== null && panes.length <= 1 && <NetTooltip topology={topology} view={view} target={hover.target} point={hover.point} />}
          {flow !== undefined && active !== undefined && activeStep !== undefined && (
            <div className="relative mt-2 flex items-center gap-3 overflow-hidden rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
              <span className="whitespace-nowrap font-mono text-muted-foreground">
                {t + 1}/{total}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <b>
                  {topology.nodes.get(activeStep.from)?.label} → {topology.nodes.get(activeStep.to)?.label}
                </b>
                <span className="text-muted-foreground"> · </span>
                {activeStep.message}
              </span>
              {follow !== null && (
                <button type="button" onClick={() => setFollow(null)} className="rounded-md border border-warning px-2 py-0.5 text-warning-text hover:bg-accent">
                  All branches
                </button>
              )}
              <button type="button" aria-label="Previous step" className="net-control" onClick={() => stepBy(-1)}>
                ◀
              </button>
              <button type="button" aria-label={playing ? "Pause" : "Play"} className="net-control" onClick={() => (t >= total - 1 && !playing ? (go(0), setPlaying(true)) : setPlaying(!playing))}>
                {playing ? "⏸" : "▶"}
              </button>
              <button type="button" aria-label="Next step" className="net-control" onClick={() => stepBy(1)}>
                ▶▶
              </button>
              <button type="button" aria-label="Close flow" className="net-control" onClick={() => open(null)}>
                ✕
              </button>
              <div className="absolute bottom-0 left-0 h-0.5 bg-primary transition-[width]" style={{ width: `${((t + 1) / Math.max(1, total)) * 100}%` }} />
            </div>
          )}
        </div>

        <aside className="flex shrink-0 flex-col gap-3 rounded-lg border border-border bg-card p-3 text-card-foreground lg:min-h-0 lg:w-[400px]">
          {selection !== null ? (
            <NodeDoc topology={topology} target={selection} flows={[...flows.values()]} onOpenFlow={open} onAsk={setPrompt} onCollapse={collapse} onClose={() => setSelection(null)} />
          ) : flow !== undefined && active !== undefined ? (
            <>
              <FlowHeader flow={flow} paths={allPaths} rpc={rpc} onDeleted={() => open(null)} />
              <UeStateCard path={active} index={activeIndex} />
              <Ladder
                topology={topology}
                path={active}
                paths={paths}
                participants={ladderParticipants}
                index={activeIndex}
                onStep={(index) => (setPlaying(false), go(index))}
                onBranch={setActivePath}
                onFork={fork}
              />
            </>
          ) : (
            <FlowLibrary flows={[...flows.values()]} jobs={state?.jobs ?? []} model={state?.model ?? ""} examples={EXAMPLES} onOpen={open} onAsk={(text) => void generate(text)} rpc={rpc} />
          )}
        </aside>
      </div>
    </div>
  );
}
