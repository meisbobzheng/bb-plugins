import { useLayoutEffect, useRef, useState } from "react";
import { isGroup, leavesUnder, type Topology, type View } from "../../network/graph";
import type { NetTarget } from "./NetStage";

interface NetTooltipProps {
  topology: Topology;
  view: View;
  target: NetTarget;
  point: { x: number; y: number };
}

function Content({ topology, view, target }: Omit<NetTooltipProps, "point">) {
  if (target.kind === "link") {
    const link = view.links.find(({ id }) => id === target.id);
    if (link === undefined) return null;
    return (
      <>
        <div className="font-mono text-[13px] font-semibold">{link.label}</div>
        {link.links.slice(0, 6).map((part) => (
          <p key={part.id} className="text-muted-foreground">
            <b className="font-mono text-foreground">{part.label}</b> {topology.nodes.get(part.a)?.label} ↔ {topology.nodes.get(part.b)?.label} · {part.protocol}
          </p>
        ))}
        <p className="font-semibold">Click for interface docs</p>
      </>
    );
  }
  const node = topology.nodes.get(target.id);
  if (node === undefined) return null;
  const group = isGroup(topology, node.id);
  return (
    <>
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] font-semibold">{node.label}</span>
        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{group ? `group · ${leavesUnder(topology, node.id).length} inside` : node.sub}</span>
      </div>
      <p>{node.summary}</p>
      <p className="font-semibold">{group && target.kind === "node" ? "Click to expand ＋" : group ? "Click for docs · − folds it back" : "Click for docs"}</p>
    </>
  );
}

export function NetTooltip({ point, ...rest }: NetTooltipProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, bounds: { width: 0, height: 0 } });
  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (element === null || parent == null) return;
    const next = { width: element.offsetWidth, height: element.offsetHeight, bounds: { width: parent.clientWidth, height: parent.clientHeight } };
    if (next.width !== size.width || next.height !== size.height || next.bounds.width !== size.bounds.width) setSize(next);
  });
  let left = point.x + 14;
  let top = point.y + 14;
  if (left + size.width > size.bounds.width - 6) left = point.x - size.width - 14;
  if (top + size.height > size.bounds.height - 6) top = point.y - size.height - 14;
  return (
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none absolute z-10 max-w-[300px] space-y-1 rounded-lg border border-border bg-popover px-3 py-2.5 text-xs leading-relaxed text-popover-foreground shadow-md"
      style={{ left: Math.max(6, left), top: Math.max(6, top) }}
    >
      <Content {...rest} />
    </div>
  );
}
