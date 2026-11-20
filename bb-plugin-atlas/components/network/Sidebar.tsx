import { useEffect, useState, type ReactNode } from "react";
import type { FlowPath } from "../../network/flows";
import { participantsOf, pathsOf } from "../../network/flows";
import { ancestors, isGroup, leavesUnder, type Topology } from "../../network/graph";
import type { FlowJob } from "../../network/schema";
import { specRefs } from "../../network/specs";
import type { NetFlow } from "../../network/types";
import { PLANE_LABEL } from "../describe";
import { errorText, type useAtlasRpc } from "../useSnapshot";
import type { NetTarget } from "./NetStage";

type Rpc = ReturnType<typeof useAtlasRpc>;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="font-mono">{Math.max(0, Math.round((now - Date.parse(since)) / 1000))}s</span>;
}

function FlowRow({ flow, onOpen }: { flow: NetFlow; onOpen(id: string): void }) {
  const branches = pathsOf(flow).length;
  return (
    <li>
      <button type="button" data-vim-item onClick={() => onOpen(flow.id)} className="w-full rounded-md px-2 py-1.5 text-left hover:bg-accent">
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{flow.title}</span>
          <span className="shrink-0 rounded-full border border-border px-1.5 text-[10px] text-muted-foreground">{flow.access}</span>
        </div>
        <div className="truncate text-[11.5px] text-muted-foreground">
          {branches > 1 ? `⑂ ${branches} branches · ` : ""}
          {flow.summary}
        </div>
      </button>
    </li>
  );
}

interface LibraryProps {
  flows: NetFlow[];
  jobs: FlowJob[];
  model: string;
  examples: readonly string[];
  onOpen(id: string): void;
  onAsk(prompt: string): void;
  rpc: Rpc;
}

export function FlowLibrary({ flows, jobs, model, examples, onOpen, onAsk, rpc }: LibraryProps) {
  const common = flows.filter(({ prompt }) => prompt === undefined);
  const yours = flows.filter(({ prompt }) => prompt !== undefined);
  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-auto" data-vim-pane>
      <div>
        <h2 className="text-lg font-semibold">Call flows</h2>
        <p className="text-[13px] text-muted-foreground">
          Pick a flow to step through it on the map, or describe one above and {model === "" ? "claude" : `claude (${model})`} writes it against this network. Click a group to expand it, and − on its frame to fold it back.
        </p>
      </div>
      {jobs.length > 0 && (
        <Section title="Generating">
          <ul className="space-y-1.5">
            {jobs.map((job) => (
              <li key={job.id} className="rounded-md border border-border px-2 py-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className={job.status === "running" ? "net-spinner" : job.status === "failed" ? "text-destructive-text" : "text-success"}>{job.status === "running" ? "" : job.status === "failed" ? "✕" : "✓"}</span>
                  <span className="min-w-0 flex-1 truncate">{job.kind === "fork" ? `Fork: ${job.prompt}` : job.prompt}</span>
                  {job.status === "running" ? (
                    <Elapsed since={job.startedAt} />
                  ) : job.status === "done" && job.flowId !== null ? (
                    <button type="button" onClick={() => onOpen(job.flowId as string)} className="underline">
                      Open
                    </button>
                  ) : null}
                  {job.status !== "running" && (
                    <button type="button" aria-label="Dismiss" onClick={() => void rpc.call("dismissJob", { id: job.id })} className="text-muted-foreground hover:text-foreground">
                      ×
                    </button>
                  )}
                </div>
                {job.status === "failed" && (
                  <div className="mt-1 flex items-start gap-2 text-destructive-text">
                    <span className="min-w-0 flex-1">{job.error}</span>
                    <button type="button" onClick={() => onAsk(job.prompt)} className="shrink-0 underline">
                      Retry
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Common flows">
        <ul>
          {common.map((flow) => (
            <FlowRow key={flow.id} flow={flow} onOpen={onOpen} />
          ))}
        </ul>
      </Section>
      <Section title="Your flows">
        {yours.length === 0 ? (
          <div className="space-y-1.5 text-xs text-muted-foreground">
            <p>Nothing generated yet. Try one:</p>
            {examples.map((example) => (
              <button key={example} type="button" onClick={() => onAsk(example)} className="block w-full rounded-md border border-dashed border-border px-2 py-1 text-left hover:bg-accent">
                ✦ {example}
              </button>
            ))}
          </div>
        ) : (
          <ul>
            {yours.map((flow) => (
              <FlowRow key={flow.id} flow={flow} onOpen={onOpen} />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

export function FlowHeader({ flow, paths, rpc, onDeleted }: { flow: NetFlow; paths: readonly FlowPath[]; rpc: Rpc; onDeleted(): void }) {
  const [saving, setSaving] = useState<string | null>(null);
  const generated = flow.prompt !== undefined;
  const save = () => {
    setSaving("Saving…");
    rpc.call("saveFlowToLibrary", { flowId: flow.id }).then(
      () => setSaving("Saved to Library"),
      (cause: unknown) => setSaving(errorText(cause)),
    );
  };
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {generated ? "Generated flow" : "Common flow"} · {flow.access}
        {paths.length > 1 ? ` · ${paths.length} branches` : ""}
      </div>
      <h2 className="mt-0.5 text-base font-semibold leading-snug">{flow.title}</h2>
      <p className="mt-1 text-[12.5px] text-muted-foreground">{flow.summary}</p>
      {generated && <p className="mt-1 text-[11.5px] italic text-muted-foreground">“{flow.prompt}”</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <button type="button" onClick={save} disabled={saving === "Saving…"} className="rounded-md border border-border px-2 py-0.5 hover:bg-accent">
          Save to Library
        </button>
        {generated && (
          <button type="button" onClick={() => void rpc.call("deleteFlow", { id: flow.id }).then(onDeleted)} className="rounded-md border border-border px-2 py-0.5 text-destructive-text hover:bg-accent">
            Delete
          </button>
        )}
        {saving !== null && <span className="text-muted-foreground">{saving}</span>}
      </div>
    </div>
  );
}

interface NodeDocProps {
  topology: Topology;
  target: NetTarget;
  flows: NetFlow[];
  onOpenFlow(id: string): void;
  onAsk(prompt: string): void;
  onCollapse(groupId: string): void;
  onClose(): void;
}

export function NodeDoc({ topology, target, flows, onOpenFlow, onAsk, onCollapse, onClose }: NodeDocProps) {
  const label = (id: string) => topology.nodes.get(id)?.label ?? id;
  const close = (
    <button type="button" onClick={onClose} className="float-right rounded-md px-1.5 text-muted-foreground hover:bg-accent" aria-label="Close">
      ×
    </button>
  );
  if (target.kind === "link") {
    const [a = "", b = ""] = target.id.split("|");
    const links = topology.network.links.filter((link) => link.via === undefined && [a, b].every((end) => [link.a, link.b, ...ancestors(topology, link.a), ...ancestors(topology, link.b)].includes(end)));
    return (
      <div className="overflow-auto">
        {close}
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Interfaces</div>
        <h2 className="mb-2 text-base font-semibold">
          {label(a)} ↔ {label(b)}
        </h2>
        <ul className="space-y-1.5 text-xs">
          {links.map((link) => (
            <li key={link.id} className="rounded-md border border-border px-2 py-1.5">
              <div className="flex items-baseline gap-2">
                <span className={`atlas-swatch atlas-swatch-${link.plane}`} />
                <b className="font-mono">{link.label}</b>
                <span className="text-muted-foreground">
                  {label(link.a)} ↔ {label(link.b)} · {link.protocol} · {PLANE_LABEL[link.plane]}
                </span>
              </div>
              {link.spec !== "" && <div className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">{specRefs(link.spec).map(({ label: ref }) => ref).join(", ")}</div>}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const node = topology.nodes.get(target.id);
  if (node === undefined) return null;
  const group = isGroup(topology, node.id);
  const leaves = new Set(leavesUnder(topology, node.id));
  const links = topology.network.links.filter((link) => leaves.has(link.a) !== leaves.has(link.b));
  const using = flows.filter((flow) => [...participantsOf(pathsOf(flow))].some((id) => leaves.has(id)));
  const parent = topology.parent.get(node.id) ?? null;
  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-auto" data-vim-pane>
      <div>
        {close}
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{group ? "Group" : node.kind === "ue" ? "Device" : "Network function"}</div>
        <h2 className="text-lg font-semibold">{node.label}</h2>
        <div className="text-[12.5px] text-muted-foreground">{node.sub}</div>
        <p className="mt-2 text-[13px]">{node.summary}</p>
        {node.spec !== "" && <p className="mt-1 font-mono text-[11px] text-muted-foreground">{node.spec}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {group && (
            <button type="button" onClick={() => onCollapse(node.id)} className="rounded-md border border-border px-2 py-0.5 hover:bg-accent">
              Collapse {node.label}
            </button>
          )}
          {parent !== null && (
            <button type="button" onClick={() => (onCollapse(parent), onClose())} className="rounded-md border border-border px-2 py-0.5 hover:bg-accent">
              Fold into {label(parent)}
            </button>
          )}
          <button type="button" onClick={() => onAsk(`Show me a typical end-to-end flow involving the ${node.label}`)} className="rounded-md border border-border px-2 py-0.5 hover:bg-accent">
            ✦ Ask for a flow
          </button>
        </div>
      </div>
      {group && (
        <Section title="Inside">
          <p className="text-xs">{(topology.children.get(node.id) ?? []).map(label).join(", ")}</p>
        </Section>
      )}
      {links.length > 0 && (
        <Section title="Interfaces">
          <ul className="space-y-0.5 text-xs">
            {links.map((link) => {
              const inside = leaves.has(link.a) ? link.a : link.b;
              const other = inside === link.a ? link.b : link.a;
              return (
                <li key={link.id} className="flex items-center gap-2">
                  <span className={`atlas-swatch atlas-swatch-${link.plane}`} />
                  <b className="font-mono">{link.label}</b>
                  <span className="truncate text-muted-foreground">
                    {group ? `${label(inside)} ↔ ` : "↔ "}
                    {label(other)} · {link.protocol}
                  </span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      {using.length > 0 && (
        <Section title="Flows through it">
          <ul>
            {using.map((flow) => (
              <li key={flow.id}>
                <button type="button" onClick={() => onOpenFlow(flow.id)} className="w-full truncate rounded-md px-1.5 py-1 text-left text-xs hover:bg-accent">
                  {flow.title}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
