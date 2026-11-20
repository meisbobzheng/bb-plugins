import { useEffect, useRef, useState } from "react";
import type { ClauseLookup } from "../../contract";
import { interfaceOf, stateAt, type FlowPath } from "../../network/flows";
import { routeOf, type Topology } from "../../network/graph";
import { specRefs, type SpecRef } from "../../network/specs";
import type { Step } from "../../network/types";
import { errorText, useAtlasRpc } from "../useSnapshot";

const ROW = 34;
const MIN_COLUMN = 52;

interface LadderProps {
  topology: Topology;
  path: FlowPath;
  paths: readonly FlowPath[];
  participants: readonly string[];
  index: number;
  onStep(index: number): void;
  onBranch(pathId: string): void;
  onFork(stepKey: string, prompt: string): Promise<void>;
}

function optionsAt(paths: readonly FlowPath[], path: FlowPath, row: number): Array<{ id: string; label: string }> {
  const prefix = path.steps.slice(0, row).map(({ key }) => key).join(",");
  const seen = new Map<string, { id: string; label: string }>();
  for (const other of paths) {
    const at = other.steps[row];
    if (at === undefined || seen.has(at.key) || other.steps.slice(0, row).map(({ key }) => key).join(",") !== prefix) continue;
    seen.set(at.key, { id: at.key === path.steps[row]?.key ? path.id : other.id, label: at.fork?.label ?? "" });
  }
  return [...seen.values()];
}

export function Ladder({ topology, path, paths, participants, index, onStep, onBranch, onFork }: LadderProps) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  useEffect(() => {
    const element = host.current;
    if (element === null || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 360));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    host.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [index, path.id]);

  const column = Math.max(MIN_COLUMN, width / Math.max(1, participants.length));
  const total = column * participants.length;
  const x = (id: string) => (participants.indexOf(id) + 0.5) * column;
  const lifelines = (
    <svg className="net-lifelines" width={total} height="100%" aria-hidden>
      {participants.map((id) => (
        <line key={id} x1={x(id)} x2={x(id)} y1={0} y2="100%" />
      ))}
    </svg>
  );

  return (
    <div ref={host} className="net-ladder min-h-0 overflow-auto" data-vim-pane>
      <div className="relative" style={{ width: total }}>
        <div className="sticky top-0 z-[1] flex bg-card pb-1" style={{ width: total }}>
          {participants.map((id) => (
            <div key={id} className="truncate px-0.5 text-center" style={{ width: column }}>
              <span className="inline-block max-w-full truncate rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10.5px] font-semibold">{topology.nodes.get(id)?.label ?? id}</span>
            </div>
          ))}
        </div>
        <div className="relative">
          <div className="pointer-events-none absolute inset-0">{lifelines}</div>
          {path.steps.map(({ step, key, fork }, row) => {
            const active = row === index;
            const forkOptions = fork === null ? [] : optionsAt(paths, path, row);
            return (
              <div key={`${path.id}:${key}`}>
                {fork !== null && (
                  <div className="relative my-1 rounded-md border border-dashed border-warning/60 bg-warning/5 px-2 py-1 text-[11px]">
                    <div className="font-semibold text-warning-text">⑂ {fork.question}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {forkOptions.length > 1 ? (
                        forkOptions.map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => onBranch(option.id)}
                            className={`rounded-full border px-2 py-0.5 ${option.id === path.id ? "border-warning bg-warning/15 font-semibold" : "border-border hover:bg-accent"}`}
                          >
                            {option.label}
                          </button>
                        ))
                      ) : (
                        <span className="rounded-full border border-warning bg-warning/15 px-2 py-0.5 font-semibold">{fork.label}</span>
                      )}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  data-active={active}
                  data-vim-item
                  onClick={() => onStep(row)}
                  className={`net-ladder-row relative block w-full text-left ${active ? "net-ladder-active" : row > index ? "opacity-45" : ""}`}
                  style={{ height: ROW }}
                  aria-label={`Step ${row + 1}: ${step.message}`}
                >
                  <Arrow topology={topology} step={step} x1={x(step.from)} x2={x(step.to)} width={total} number={row + 1} />
                </button>
                {active && (
                  <div className="sticky left-0" style={{ width }}>
                    <StepDetails topology={topology} step={step} stepKey={key} onFork={onFork} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Arrow({ topology, step, x1, x2, width, number }: { topology: Topology; step: Step; x1: number; x2: number; width: number; number: number }) {
  const left = Math.min(x1, x2);
  const span = Math.abs(x2 - x1);
  const dir = x2 >= x1 ? 1 : -1;
  const label = `${interfaceOf(topology, step)} · ${step.message}`;
  const room = Math.max(span, 150);
  const max = Math.floor(room / 5.9);
  const shown = label.length > max ? `${label.slice(0, max - 1)}…` : label;
  const middle = Math.min(Math.max(left + span / 2, room / 2 + 2), width - room / 2 - 2);
  return (
    <svg width={width} height={ROW} className="net-arrow overflow-visible">
      <text x={4} y={ROW - 8} className="net-arrow-number">
        {number}
      </text>
      <text x={middle} y={13} textAnchor="middle" className="net-arrow-label">
        {shown}
      </text>
      <line x1={x1} x2={x2 - dir * 6} y1={ROW - 11} y2={ROW - 11} className="net-arrow-line" />
      <path d={`M${x2},${ROW - 11} l${-dir * 7},-4 v8 z`} className="net-arrow-head" />
    </svg>
  );
}

const clauseCache = new Map<string, Promise<ClauseLookup>>();

function SpecChip({ value }: { value: SpecRef }) {
  const rpc = useAtlasRpc();
  const [open, setOpen] = useState(false);
  const [lookup, setLookup] = useState<ClauseLookup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toggle = () => {
    setOpen(!open);
    if (open || value.clause === "" || lookup !== null) return;
    const key = `${value.spec} ${value.clause}`;
    const pending = clauseCache.get(key) ?? rpc.call("specClause", { spec: value.spec, clause: value.clause });
    clauseCache.set(key, pending);
    pending.then(setLookup, (cause: unknown) => setError(errorText(cause)));
  };
  return (
    <span className="contents">
      <button type="button" onClick={toggle} aria-expanded={open} className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-[10.5px] hover:border-primary">
        {value.label}
      </button>
      {open && value.clause !== "" && (
        <div className="mt-1 w-full rounded-md border border-border bg-background p-2 text-[11.5px]">
          {error !== null ? (
            <span className="text-destructive-text">{error}</span>
          ) : lookup === null ? (
            <span className="text-muted-foreground">Looking up {value.label}…</span>
          ) : !lookup.available ? (
            <span className="text-muted-foreground">Turn on the Spec Search plugin to read clauses here.</span>
          ) : lookup.clause === null ? (
            <span className="text-warning-text">Spec Search has no clause {value.label}. Fetch the spec there, or treat this citation as unverified.</span>
          ) : (
            <>
              <div className="font-semibold">
                ✓ {lookup.clause.spec} §{lookup.clause.clause} {lookup.clause.title}
              </div>
              <p className="mt-1 max-h-40 overflow-auto whitespace-pre-line text-muted-foreground">{lookup.clause.body.slice(0, 1200)}</p>
            </>
          )}
        </div>
      )}
    </span>
  );
}

function StepDetails({ topology, step, stepKey, onFork }: { topology: Topology; step: Step; stepKey: string; onFork: LadderProps["onFork"] }) {
  const [forking, setForking] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { hops, logical } = routeOf(topology, step.from, step.to, step.via);
  const label = (id: string) => topology.nodes.get(id)?.label ?? id;
  const carried = hops.length > 1 ? [step.from, ...hops.map(({ to }) => to)].map(label).join(" → ") : null;
  const protocol = step.protocol ?? logical?.protocol ?? hops[0]?.link?.protocol ?? "HTTP/2 SBI";
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onFork(stepKey, prompt);
      setForking(false);
      setPrompt("");
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="relative z-[1] mx-1 mb-2 space-y-2 rounded-lg border border-primary/40 bg-card p-2.5 text-xs shadow-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{step.message}</span>
        <span className="font-mono text-[11px] text-muted-foreground">
          {interfaceOf(topology, step)} · {protocol}
        </span>
      </div>
      {carried !== null && <div className="font-mono text-[11px] text-muted-foreground">carried {carried}</div>}
      {step.note !== undefined && step.note !== "" && <p className="leading-relaxed">{step.note}</p>}
      {(step.ies ?? []).length > 0 && (
        <div className="flex flex-wrap gap-1">
          {step.ies?.map((ie) => (
            <span key={ie} className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[10.5px] text-secondary-foreground">
              {ie}
            </span>
          ))}
        </div>
      )}
      {step.spec !== undefined && step.spec !== "" && (
        <div className="flex flex-wrap gap-1">
          {specRefs(step.spec).map((ref) => (
            <SpecChip key={ref.label} value={ref} />
          ))}
        </div>
      )}
      {forking ? (
        <form
          className="space-y-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (prompt.trim().length >= 3 && !busy) void submit();
          }}
        >
          <textarea
            autoFocus
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="What if… e.g. the AUSF rejects the UE here"
            rows={2}
            className="w-full resize-none rounded-md border border-border bg-background px-2 py-1 text-xs"
          />
          {error !== null && <div className="text-destructive-text">{error}</div>}
          <div className="flex gap-1.5">
            <button type="submit" disabled={busy || prompt.trim().length < 3} className="rounded-md bg-foreground px-2 py-1 text-background disabled:opacity-50">
              {busy ? "Starting…" : "Generate branch"}
            </button>
            <button type="button" onClick={() => setForking(false)} className="rounded-md border border-border px-2 py-1 hover:bg-accent">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setForking(true)} className="rounded-md border border-border px-2 py-0.5 text-[11px] hover:bg-accent">
          ⑂ Fork from here…
        </button>
      )}
    </div>
  );
}

export function UeStateCard({ path, index }: { path: FlowPath; index: number }) {
  const state = stateAt(path, index);
  if (state.values.length === 0 && state.timers.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-background p-2">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">UE state</div>
      <div className="flex flex-wrap gap-1">
        {state.values.map(({ key, value, changed }) => (
          <span key={key} className={`rounded-md border px-1.5 py-0.5 text-[11px] ${changed ? "border-primary bg-primary/10" : "border-border"}`}>
            <span className="text-muted-foreground">{key}</span> <span className="font-mono font-semibold">{value}</span>
          </span>
        ))}
        {state.timers.map(({ name, changed }) => (
          <span key={name} className={`rounded-md border px-1.5 py-0.5 font-mono text-[11px] ${changed ? "border-warning bg-warning/15" : "border-warning/50"}`}>
            ⏱ {name}
          </span>
        ))}
      </div>
    </div>
  );
}
