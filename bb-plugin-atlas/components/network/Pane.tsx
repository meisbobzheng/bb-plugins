import { useEffect, useRef } from "react";
import type { Topology, View } from "../../network/graph";
import type { NetLayout } from "../../network/layout";
import { routeOf } from "../../network/graph";
import type { Step } from "../../network/types";
import { NetStage, type NetEvents, type NetHighlight } from "./NetStage";

interface PaneProps {
  topology: Topology;
  view: View;
  layout: NetLayout;
  step: Step | null;
  run: number;
  selected: readonly string[];
  events: NetEvents;
  fitKey: string;
}

function stepHighlight(stage: NetStage, topology: Topology, view: View, step: Step): { highlight: NetHighlight; points: ReturnType<NetStage["routePoints"]> } {
  const route = stage.routePoints(step);
  const { logical, hops } = routeOf(topology, step.from, step.to, step.via);
  const from = view.rep.get(step.from) ?? step.from;
  const to = view.rep.get(step.to) ?? step.to;
  const label = step.interface ?? logical?.label ?? hops[0]?.link?.label ?? "SBI";
  const carried = hops.length > 1 && from !== to;
  const plane = logical?.plane ?? hops[0]?.link?.plane ?? "control";
  return {
    highlight: { nodes: [from, to], links: route.links, buses: route.buses, arc: carried ? { a: from, b: to, label, plane } : null, dim: true },
    points: route,
  };
}

export function Pane({ topology, view, layout, step, run, selected, events, fitKey }: PaneProps) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<NetStage | null>(null);
  const handlers = useRef(events);
  handlers.current = events;
  const shown = useRef(false);
  const moved = useRef(0);

  useEffect(() => {
    if (host.current === null) return;
    const created = new NetStage(host.current, topology, {
      hover: (target, point) => handlers.current.hover(target, point),
      activate: (target) => handlers.current.activate(target),
      collapse: (id) => handlers.current.collapse(id),
      background: () => handlers.current.background(),
    });
    stage.current = created;
    return () => {
      created.destroy();
      stage.current = null;
      shown.current = false;
    };
  }, [topology]);

  useEffect(() => {
    stage.current?.update(view, layout, shown.current);
    moved.current = shown.current ? performance.now() : 0;
    shown.current = true;
  }, [view, layout]);

  useEffect(() => {
    stage.current?.fitTo(null);
  }, [fitKey]);

  useEffect(() => {
    const current = stage.current;
    if (current === null) return;
    if (step === null) {
      current.highlight(selected.length === 0 ? null : { nodes: selected, links: [], buses: [], arc: null, dim: true });
      return;
    }
    const settle = Math.max(60, 520 - (performance.now() - moved.current));
    const timer = setTimeout(() => {
      const { highlight, points } = stepHighlight(current, topology, view, step);
      current.highlight(highlight);
      if (points.inside !== null) current.ping(points.inside);
      void current.pulse(points.points, highlight.arc?.plane ?? "control");
    }, settle);
    return () => clearTimeout(timer);
  }, [step, run, view, layout, selected]);

  return <div ref={host} className="absolute inset-0" data-testid="network-stage" />;
}
