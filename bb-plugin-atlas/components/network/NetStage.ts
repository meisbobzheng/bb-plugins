import type { Box } from "../../contract";
import { ancestors, isGroup, leavesUnder, routeOf, sameBus, type Topology, type View, type VisibleLink } from "../../network/graph";
import type { Bus, NetLayout } from "../../network/layout";
import type { Step } from "../../network/types";
import { border, center, easeInOut, lerp, lerpBox, type Point } from "../stage/geometry";

export type NetTarget = { kind: "node" | "link" | "frame"; id: string };

export interface NetEvents {
  hover(target: NetTarget | null, point: { x: number; y: number }): void;
  activate(target: NetTarget): void;
  collapse(groupId: string): void;
  background(): void;
}

export interface NetHighlight {
  nodes: readonly string[];
  links: readonly string[];
  buses: readonly string[];
  arc: { a: string; b: string; label: string; plane: string } | null;
  dim: boolean;
}

const SVG = "http://www.w3.org/2000/svg";
const TWEEN_MS = 460;
const PULSE_MS = 900;
const MIN_ZOOM = 0.25;
const MIN_VIEW = 1000;

type Frame = (now: number) => void;
const requestFrame = (callback: Frame): number =>
  typeof requestAnimationFrame === "function" ? requestAnimationFrame(callback) : (setTimeout(() => callback(performance.now()), 16) as unknown as number);
const cancelFrame = (id: number) => (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame(id) : clearTimeout(id));

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  parent?.appendChild(element);
  return element;
}

function text(parent: Element, attrs: Record<string, string | number>, value: string): SVGTextElement {
  const node = el("text", attrs, parent);
  node.textContent = value;
  return node;
}

const set = (element: Element, attrs: Record<string, string | number>) => {
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
};

const fit = (value: string, width: number, charWidth: number) => {
  const max = Math.max(3, Math.floor(width / charWidth));
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
};

const pillWidth = (label: string) => label.length * 6.8 + 16;

interface Tween {
  from: Box;
  to: Box;
  fromOpacity: number;
  toOpacity: number;
  box: Box;
  opacity: number;
  leaving: boolean;
}

interface ElementView {
  g: SVGGElement;
  tween: Tween;
  render(box: Box, opacity: number): void;
}

interface LinkView {
  link: VisibleLink;
  g: SVGGElement;
  lines: SVGLineElement[];
  pill: SVGRectElement;
  label: SVGTextElement;
  opacity: { from: number; to: number; now: number };
  leaving: boolean;
}

interface BusView {
  bus: Bus;
  g: SVGGElement;
  line: SVGLineElement;
  stubs: SVGGElement;
  from: Bus;
  opacity: { from: number; to: number; now: number };
  leaving: boolean;
}

export class NetStage {
  private readonly svg: SVGSVGElement;
  private readonly layers: Record<"frames" | "buses" | "links" | "nodes" | "overlay", SVGGElement>;
  private readonly elements = new Map<string, ElementView>();
  private readonly links = new Map<string, LinkView>();
  private readonly buses = new Map<string, BusView>();
  private view: View | null = null;
  private layout: NetLayout | null = null;
  private tweenStart = -1;
  private camera: { from: Box; to: Box; now: Box; start: number } = { from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 }, now: { x: 0, y: 0, w: 1, h: 1 }, start: -1 };
  private focus: Box | null = null;
  private frame = 0;
  private drag: { x: number; y: number; box: Box } | null = null;
  private readonly resize: ResizeObserver | null;

  constructor(
    private readonly host: HTMLElement,
    private readonly topology: Topology,
    private readonly events: NetEvents,
  ) {
    this.svg = el("svg", { class: "atlas-svg net-svg", preserveAspectRatio: "xMidYMid meet" });
    host.appendChild(this.svg);
    const bg = el("rect", { class: "atlas-bg", x: -1e5, y: -1e5, width: 2e5, height: 2e5 }, this.svg);
    bg.addEventListener("click", () => this.events.background());
    this.layers = {
      frames: el("g", {}, this.svg),
      buses: el("g", {}, this.svg),
      links: el("g", {}, this.svg),
      nodes: el("g", {}, this.svg),
      overlay: el("g", { class: "net-overlay" }, this.svg),
    };
    this.bindCamera(bg);
    this.resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.refit(false)) : null;
    this.resize?.observe(host);
    const loop: Frame = (now) => {
      this.step(now);
      this.frame = requestFrame(loop);
    };
    this.frame = requestFrame(loop);
  }

  private point(event: MouseEvent) {
    const rect = this.host.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private bind(element: SVGElement, target: NetTarget): void {
    element.addEventListener("mouseenter", (event) => this.events.hover(target, this.point(event)));
    element.addEventListener("mousemove", (event) => this.events.hover(target, this.point(event)));
    element.addEventListener("mouseleave", (event) => this.events.hover(null, this.point(event)));
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      this.events.activate(target);
    });
  }

  private bindCamera(bg: SVGRectElement): void {
    this.svg.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const rect = this.svg.getBoundingClientRect();
        if (rect.width === 0) return;
        const box = this.camera.now;
        const scale = Math.exp(Math.max(-0.5, Math.min(0.5, event.deltaY * 0.0022)));
        const limit = (this.layout?.canvas.w ?? box.w) / MIN_ZOOM;
        const w = Math.min(limit, Math.max(120, box.w * scale));
        const k = w / box.w;
        const px = box.x + ((event.clientX - rect.left) / rect.width) * box.w;
        const py = box.y + ((event.clientY - rect.top) / rect.height) * box.h;
        this.setCamera({ x: px - (px - box.x) * k, y: py - (py - box.y) * k, w, h: box.h * k }, false);
      },
      { passive: false },
    );
    bg.addEventListener("pointerdown", (event) => {
      this.drag = { x: event.clientX, y: event.clientY, box: this.camera.now };
      bg.setPointerCapture?.(event.pointerId);
    });
    bg.addEventListener("pointermove", (event) => {
      const drag = this.drag;
      const rect = this.svg.getBoundingClientRect();
      if (drag === null || rect.width === 0) return;
      const k = Math.max(drag.box.w / rect.width, drag.box.h / rect.height);
      this.setCamera({ ...drag.box, x: drag.box.x - (event.clientX - drag.x) * k, y: drag.box.y - (event.clientY - drag.y) * k }, false);
    });
    bg.addEventListener("pointerup", () => (this.drag = null));
  }

  private setCamera(box: Box, animate: boolean): void {
    this.camera = { from: this.camera.now, to: box, now: animate ? this.camera.now : box, start: animate ? performance.now() : -1 };
    if (!animate) this.applyCamera(box);
  }

  private applyCamera(box: Box): void {
    this.svg.setAttribute("viewBox", `${box.x} ${box.y} ${box.w} ${box.h}`);
  }

  fitTo(box: Box | null, animate = true): void {
    this.focus = box;
    this.refit(animate);
  }

  refit(animate = true): void {
    const target = this.focus ?? this.layout?.canvas;
    if (target === undefined || target.w === 0) return;
    const rect = this.host.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 1.6;
    const pad = 24;
    let w = Math.max(MIN_VIEW, target.w + pad * 2);
    let h = target.h + pad * 2;
    if (w / h > aspect) h = w / aspect;
    else w = h * aspect;
    this.setCamera({ x: target.x + target.w / 2 - w / 2, y: target.y + target.h / 2 - h / 2, w, h }, animate);
  }

  update(view: View, layout: NetLayout, animate: boolean): void {
    const previous = this.layout;
    this.view = view;
    this.layout = layout;
    const animated = animate && previous !== null;
    const oldBox = (key: string): Box | undefined => this.elements.get(key)?.tween.box;
    const shrunk = (box: Box, size: Box): Box => ({ x: box.x + box.w / 2 - size.w / 4, y: box.y + box.h / 2 - size.h / 4, w: size.w / 2, h: size.h / 2 });
    const nearest = (id: string, size: Box, lookup: (up: string) => Box | undefined): Box | undefined => {
      for (const up of ancestors(this.topology, id)) {
        const box = lookup(up);
        if (box !== undefined) return shrunk(box, size);
      }
      return undefined;
    };
    const frameBox = (id: string) => layout.frames.find((frame) => frame.id === id)?.box;

    const wanted = new Map<string, { id: string; box: Box; make: () => ElementView }>();
    for (const frame of layout.frames) wanted.set(`frame:${frame.id}`, { id: frame.id, box: frame.box, make: () => this.makeFrame(frame.id, frame.depth) });
    for (const lane of layout.lanes) wanted.set(`lane:${lane.id}`, { id: lane.id.split(":")[0] ?? "", box: lane.box, make: () => this.makeLane(lane.kind) });
    for (const id of view.nodes) wanted.set(id, { id, box: layout.nodes[id] as Box, make: () => this.makeNode(id) });

    for (const [key, element] of this.elements) {
      const next = wanted.get(key);
      const t = element.tween;
      if (next !== undefined) {
        Object.assign(t, { from: t.box, to: next.box, fromOpacity: t.opacity, toOpacity: 1, leaving: false });
        continue;
      }
      if (t.leaving) continue;
      const id = key.startsWith("lane:") ? (key.split(":")[1] ?? "") : key.replace(/^frame:/, "");
      const into = (key === id ? frameBox(id) : layout.nodes[id]) ?? nearest(id, t.box, (up) => layout.nodes[up]) ?? t.box;
      Object.assign(t, { from: t.box, to: into, fromOpacity: t.opacity, toOpacity: 0, leaving: true });
    }
    for (const [key, next] of wanted) {
      if (this.elements.has(key)) continue;
      const element = next.make();
      const counterpart = key === next.id ? oldBox(`frame:${next.id}`) : oldBox(next.id);
      const start = animated ? (counterpart ?? nearest(next.id, next.box, (up) => oldBox(up) ?? oldBox(`frame:${up}`)) ?? next.box) : next.box;
      Object.assign(element.tween, { from: start, to: next.box, fromOpacity: animated ? 0 : 1, toOpacity: 1, box: start, opacity: 0 });
      this.elements.set(key, element);
    }

    const keep = new Set(view.links.map(({ id }) => id));
    for (const [id, link] of this.links) {
      if (keep.has(id)) continue;
      link.leaving = true;
      link.opacity = { from: link.opacity.now, to: 0, now: link.opacity.now };
    }
    for (const link of view.links) {
      const existing = this.links.get(link.id);
      if (existing !== undefined) {
        if (existing.link.label !== link.label) {
          existing.label.textContent = link.label;
          existing.pill.setAttribute("width", String(pillWidth(link.label)));
        }
        existing.link = link;
        existing.leaving = false;
        existing.opacity = { from: existing.opacity.now, to: 1, now: existing.opacity.now };
        continue;
      }
      this.links.set(link.id, this.makeLink(link, animated ? 0 : 1));
    }

    const busKeep = new Set(layout.buses.map(({ id }) => id));
    for (const [id, bus] of this.buses) {
      if (busKeep.has(id)) continue;
      bus.leaving = true;
      bus.opacity = { from: bus.opacity.now, to: 0, now: bus.opacity.now };
    }
    for (const bus of layout.buses) {
      const existing = this.buses.get(bus.id);
      if (existing !== undefined) {
        Object.assign(existing, { from: existing.bus, bus, leaving: false, opacity: { from: existing.opacity.now, to: 1, now: existing.opacity.now } });
        continue;
      }
      this.buses.set(bus.id, this.makeBus(bus, animated ? 0 : 1));
    }

    this.tweenStart = animate ? performance.now() : -1;
    if (!animate) this.render(1);
    this.refit(animated);
  }

  private makeNode(id: string): ElementView {
    const node = this.topology.nodes.get(id);
    const group = isGroup(this.topology, id);
    const g = el("g", { class: `atlas-node net-node net-kind-${node?.kind ?? "nf"}${group ? " net-collapsed" : ""}`, "data-id": id }, this.layers.nodes);
    const inner = el("g", {}, g);
    const box = this.layout?.nodes[id] ?? { x: 0, y: 0, w: 120, h: 56 };
    if (group) for (const offset of [6, 3]) el("rect", { class: "net-stack", x: offset, y: offset, width: box.w, height: box.h, rx: 12 }, inner);
    el("rect", { class: "atlas-node-body", x: 0, y: 0, width: box.w, height: box.h, rx: group ? 12 : 10 }, inner);
    if (!group) el("rect", { class: "atlas-node-accent", x: 0, y: 12, width: 4, height: box.h - 24, rx: 2 }, inner);
    text(inner, { class: "atlas-node-label net-label", x: 14, y: group ? 26 : box.h / 2 - 2 }, node?.label ?? id);
    text(inner, { class: "atlas-node-sub", x: 14, y: group ? 43 : box.h / 2 + 14 }, fit(node?.sub ?? "", box.w - 22, 6.3));
    if (group) {
      const count = leavesUnder(this.topology, id).length;
      text(inner, { class: "atlas-thumb-cta", x: box.w - 12, y: box.h - 10, "text-anchor": "end" }, `${count} inside · expand ＋`);
    }
    this.bind(g, { kind: "node", id });
    const tween = this.blankTween();
    return {
      g,
      tween,
      render: (b, opacity) => {
        const s = b.w / box.w;
        g.setAttribute("transform", `translate(${b.x} ${b.y}) scale(${s})`);
        g.style.opacity = String(opacity);
        g.style.pointerEvents = opacity < 0.6 ? "none" : "";
      },
    };
  }

  private makeFrame(id: string, depth: number): ElementView {
    const node = this.topology.nodes.get(id);
    const g = el("g", { class: `net-frame net-depth-${Math.min(depth, 3)}`, "data-id": id }, this.layers.frames);
    const rect = el("rect", { class: "net-frame-box", rx: 14 }, g);
    const head = el("g", { class: "net-frame-head" }, g);
    const title = text(head, { class: "net-frame-title" }, node?.label ?? id);
    const sub = text(head, { class: "net-frame-sub" }, node?.sub ?? "");
    const button = el("g", { class: "net-collapse", role: "button", "aria-label": `Collapse ${node?.label ?? id}` }, g);
    const circle = el("circle", { r: 10 }, button);
    const minus = text(button, { "text-anchor": "middle" }, "−");
    this.bind(head, { kind: "frame", id });
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.events.collapse(id);
    });
    const tween = this.blankTween();
    return {
      g,
      tween,
      render: (b, opacity) => {
        set(rect, { x: b.x, y: b.y, width: Math.max(0, b.w), height: Math.max(0, b.h) });
        set(title, { x: b.x + 14, y: b.y + 22 });
        set(sub, { x: b.x + 22 + (node?.label.length ?? 0) * 8.4, y: b.y + 22 });
        set(circle, { cx: b.x + b.w - 18, cy: b.y + 17 });
        set(minus, { x: b.x + b.w - 18, y: b.y + 22 });
        g.style.opacity = String(opacity);
        g.style.pointerEvents = opacity < 0.6 ? "none" : "";
      },
    };
  }

  private makeLane(kind: "control" | "user"): ElementView {
    const g = el("g", { class: `net-lane net-lane-${kind}` }, this.layers.frames);
    const rect = el("rect", { class: "net-lane-box", rx: 10 }, g);
    const label = text(g, { class: "net-lane-title" }, kind === "control" ? "CONTROL PLANE" : "USER PLANE");
    const tween = this.blankTween();
    return {
      g,
      tween,
      render: (b, opacity) => {
        set(rect, { x: b.x, y: b.y, width: Math.max(0, b.w), height: Math.max(0, b.h) });
        set(label, { x: b.x + 10, y: b.y + 16 });
        g.style.opacity = String(opacity);
      },
    };
  }

  private makeLink(link: VisibleLink, opacity: number): LinkView {
    const g = el("g", { class: `atlas-edge atlas-${link.plane}`, "data-id": link.id }, this.layers.links);
    const hit = el("line", { class: "atlas-edge-hit" }, g);
    const line = el("line", { class: "atlas-edge-line" }, g);
    const pill = el("rect", { class: "atlas-pill", width: pillWidth(link.label), height: 20, rx: 10 }, g);
    const label = text(g, { class: "atlas-pill-text net-pill-text", "text-anchor": "middle" }, link.label);
    this.bind(g, { kind: "link", id: link.id });
    return { link, g, lines: [hit, line], pill, label, opacity: { from: opacity, to: 1, now: opacity }, leaving: false };
  }

  private makeBus(bus: Bus, opacity: number): BusView {
    const g = el("g", { class: "net-bus" }, this.layers.buses);
    const stubs = el("g", { class: "net-bus-stubs" }, g);
    const line = el("line", { class: "net-bus-line" }, g);
    el("rect", { class: "atlas-pill net-bus-pill", width: 40, height: 18, rx: 9 }, g);
    text(g, { class: "atlas-pill-text net-pill-text net-bus-text", "text-anchor": "middle" }, "SBI");
    return { bus, g, line, stubs, from: bus, opacity: { from: opacity, to: 1, now: opacity }, leaving: false };
  }

  private blankTween(): Tween {
    const zero = { x: 0, y: 0, w: 0, h: 0 };
    return { from: zero, to: zero, fromOpacity: 0, toOpacity: 1, box: zero, opacity: 0, leaving: false };
  }

  private step(now: number): void {
    if (this.camera.start >= 0) {
      const u = Math.min(1, (now - this.camera.start) / TWEEN_MS);
      this.camera.now = lerpBox(this.camera.from, this.camera.to, easeInOut(u));
      this.applyCamera(this.camera.now);
      if (u >= 1) this.camera.start = -1;
    }
    if (this.tweenStart < 0) return;
    const u = Math.min(1, (now - this.tweenStart) / TWEEN_MS);
    this.render(easeInOut(u));
    if (u >= 1) this.tweenStart = -1;
  }

  private render(u: number): void {
    for (const [key, view] of this.elements) {
      const t = view.tween;
      t.box = lerpBox(t.from, t.to, u);
      t.opacity = lerp(t.fromOpacity, t.toOpacity, u);
      view.render(t.box, t.opacity);
      if (u >= 1 && t.leaving) {
        view.g.remove();
        this.elements.delete(key);
      }
    }
    for (const [id, link] of this.links) {
      link.opacity.now = lerp(link.opacity.from, link.opacity.to, u);
      this.placeLink(link);
      if (u >= 1 && link.leaving) {
        link.g.remove();
        this.links.delete(id);
      }
    }
    for (const [id, bus] of this.buses) {
      bus.opacity.now = lerp(bus.opacity.from, bus.opacity.to, u);
      this.placeBus(bus, u);
      if (u >= 1 && bus.leaving) {
        bus.g.remove();
        this.buses.delete(id);
      }
    }
  }

  private nodeBox(id: string): Box | undefined {
    return this.elements.get(id)?.tween.box ?? this.layout?.nodes[id];
  }

  private placeLink(view: LinkView): void {
    const a = this.nodeBox(view.link.a);
    const b = this.nodeBox(view.link.b);
    if (a === undefined || b === undefined) return;
    const p = border(a, center(b));
    const q = border(b, center(a));
    for (const line of view.lines) set(line, { x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
    const mx = (p[0] + q[0]) / 2;
    const my = (p[1] + q[1]) / 2;
    const w = Number(view.pill.getAttribute("width"));
    set(view.pill, { x: mx - w / 2, y: my - 10 });
    set(view.label, { x: mx, y: my + 4 });
    const fits = Math.hypot(q[0] - p[0], q[1] - p[1]) > w + 12;
    view.pill.style.display = fits ? "" : "none";
    view.label.style.display = fits ? "" : "none";
    view.g.style.opacity = String(view.opacity.now);
    view.g.classList.toggle("atlas-gone", view.opacity.now < 0.02);
  }

  private placeBus(view: BusView, u: number): void {
    const y = lerp(view.from.y, view.bus.y, u);
    const x1 = lerp(view.from.x1, view.bus.x1, u);
    const x2 = lerp(view.from.x2, view.bus.x2, u);
    set(view.line, { x1, y1: y, x2, y2: y });
    const pill = view.g.querySelector(".net-bus-pill");
    const label = view.g.querySelector(".net-bus-text");
    if (pill !== null) set(pill, { x: x1 - 44, y: y - 9 });
    if (label !== null) set(label, { x: x1 - 24, y: y + 4 });
    view.stubs.replaceChildren();
    for (const id of view.bus.members) {
      const box = this.nodeBox(id);
      if (box === undefined) continue;
      const cx = box.x + box.w / 2;
      const edge = box.y + box.h / 2 < y ? box.y + box.h : box.y;
      el("line", { x1: cx, y1: edge, x2: cx, y2: y, "data-member": id }, view.stubs);
    }
    view.g.style.opacity = String(view.opacity.now);
  }

  highlight(highlight: NetHighlight | null): void {
    this.svg.classList.toggle("atlas-focus", highlight?.dim === true);
    for (const element of this.svg.querySelectorAll(".atlas-on")) element.classList.remove("atlas-on");
    this.layers.overlay.replaceChildren();
    if (highlight === null) return;
    for (const id of highlight.nodes) this.elements.get(id)?.g.classList.add("atlas-on");
    for (const id of highlight.links) this.links.get(id)?.g.classList.add("atlas-on");
    for (const id of highlight.buses) this.buses.get(id)?.g.classList.add("atlas-on");
    const arc = highlight.arc;
    const a = arc === null ? undefined : this.nodeBox(arc.a);
    const b = arc === null ? undefined : this.nodeBox(arc.b);
    if (arc === null || a === undefined || b === undefined || arc.a === arc.b) return;
    const p = center(a);
    const q = center(b);
    const lift = Math.min(140, Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.28);
    const c: Point = [(p[0] + q[0]) / 2, Math.min(p[1], q[1]) - lift];
    const g = el("g", { class: `net-arc atlas-${arc.plane}` }, this.layers.overlay);
    el("path", { d: `M${p[0]},${p[1] - a.h / 2} Q${c[0]},${c[1]} ${q[0]},${q[1] - b.h / 2}`, class: "net-arc-path" }, g);
    const mid: Point = [(p[0] + 2 * c[0] + q[0]) / 4, (p[1] - a.h / 2 + 2 * c[1] + q[1] - b.h / 2) / 4];
    const w = pillWidth(arc.label);
    el("rect", { class: "atlas-pill", x: mid[0] - w / 2, y: mid[1] - 10, width: w, height: 20, rx: 10 }, g);
    text(g, { class: "atlas-pill-text net-pill-text", x: mid[0], y: mid[1] + 4, "text-anchor": "middle" }, arc.label);
  }

  routePoints(step: Step): { points: Point[]; links: string[]; buses: string[]; inside: string | null } {
    const view = this.view;
    const empty = { points: [], links: [], buses: [], inside: null };
    if (view === null) return empty;
    const { hops } = routeOf(this.topology, step.from, step.to, step.via);
    const points: Point[] = [];
    const links: string[] = [];
    const buses: string[] = [];
    for (const hop of hops) {
      const x = view.rep.get(hop.from);
      const y = view.rep.get(hop.to);
      const a = x === undefined ? undefined : this.nodeBox(x);
      const b = y === undefined ? undefined : this.nodeBox(y);
      if (x === undefined || y === undefined || a === undefined || b === undefined || x === y) continue;
      const bus = sameBus(this.topology, hop.from, hop.to) ? this.layout?.buses.find((candidate) => candidate.members.includes(x) && candidate.members.includes(y)) : undefined;
      if (bus !== undefined) {
        const ay = a.y + a.h / 2 < bus.y ? a.y + a.h : a.y;
        const by = b.y + b.h / 2 < bus.y ? b.y + b.h : b.y;
        points.push([a.x + a.w / 2, ay], [a.x + a.w / 2, bus.y], [b.x + b.w / 2, bus.y], [b.x + b.w / 2, by]);
        buses.push(bus.id);
        continue;
      }
      points.push(border(a, center(b)), border(b, center(a)));
      links.push(x < y ? `${x}|${y}` : `${y}|${x}`);
    }
    const from = view.rep.get(step.from);
    const inside = points.length === 0 && from !== undefined && from === view.rep.get(step.to) ? from : null;
    return { points, links, buses, inside };
  }

  pulse(points: readonly Point[], plane: string): Promise<void> {
    if (points.length < 2) return Promise.resolve();
    const lengths = points.slice(1).map((point, index) => Math.hypot(point[0] - (points[index] as Point)[0], point[1] - (points[index] as Point)[1]));
    const total = lengths.reduce((sum, value) => sum + value, 0) || 1;
    const circle = el("circle", { r: 7, class: `atlas-pulse atlas-${plane}` }, this.svg);
    const start = performance.now();
    const duration = Math.min(1600, Math.max(PULSE_MS, total * 1.4));
    return new Promise((done) => {
      const run: Frame = (now) => {
        const u = easeInOut(Math.min(1, (now - start) / duration));
        let distance = u * total;
        let index = 0;
        while (index < lengths.length - 1 && distance > (lengths[index] as number)) distance -= lengths[index++] as number;
        const p = points[index] as Point;
        const q = points[index + 1] as Point;
        const f = (lengths[index] as number) === 0 ? 1 : distance / (lengths[index] as number);
        set(circle, { cx: lerp(p[0], q[0], f), cy: lerp(p[1], q[1], f) });
        if (now - start < duration && circle.isConnected) requestFrame(run);
        else {
          circle.remove();
          done();
        }
      };
      requestFrame(run);
    });
  }

  ping(id: string): void {
    const g = this.elements.get(id)?.g;
    if (g === undefined) return;
    g.classList.remove("atlas-ping");
    void g.getBoundingClientRect();
    g.classList.add("atlas-ping");
  }

  boxesOf(ids: Iterable<string>): Box | null {
    const boxes = [...ids].flatMap((id) => {
      const box = this.layout?.nodes[id];
      return box === undefined ? [] : [box];
    });
    if (boxes.length === 0) return null;
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  }

  destroy(): void {
    cancelFrame(this.frame);
    this.resize?.disconnect();
    this.svg.remove();
  }
}
