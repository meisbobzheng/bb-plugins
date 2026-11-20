import type { Box } from "../contract.js";
import { isGroup, leavesUnder, type Topology, type View } from "./graph.js";
import type { Arrange, Item, Lane, NetNode } from "./types.js";

export interface Frame {
  id: string;
  box: Box;
  depth: number;
}

export interface LaneBox {
  id: string;
  kind: Lane["lane"];
  box: Box;
}

export interface Bus {
  id: string;
  y: number;
  x1: number;
  x2: number;
  members: string[];
}

export interface NetLayout {
  canvas: Box;
  nodes: Record<string, Box>;
  frames: Frame[];
  lanes: LaneBox[];
  buses: Bus[];
}

export const GAP = 28;
export const FRAME = { side: 14, top: 34, bottom: 14 } as const;
export const LANE = { side: 10, top: 24, bottom: 10 } as const;
const BUS_GAP = 46;
const CANVAS_PAD = 32;

interface Block {
  w: number;
  h: number;
  draw(x: number, y: number, w: number, h: number): void;
}

export function nodeSize(node: NetNode, collapsedGroup: boolean): { w: number; h: number } {
  if (node.kind === "ue") return { w: 104, h: 60 };
  const text = Math.max(node.label.length * 9.2 + 30, node.sub.length * 6.3 + 30);
  if (collapsedGroup) return { w: Math.round(Math.min(230, Math.max(156, text + 26))), h: 70 };
  return { w: Math.round(Math.min(220, Math.max(118, text))), h: 58 };
}

export function layoutOf(topology: Topology, view: View, expanded: ReadonlySet<string>): NetLayout {
  const visible = new Set(view.nodes);
  const out: NetLayout = { canvas: { x: 0, y: 0, w: 0, h: 0 }, nodes: {}, frames: [], lanes: [], buses: [] };
  const shown = (id: string): boolean => visible.has(id) || (isGroup(topology, id) && expanded.has(id) && leavesUnder(topology, id).some((leaf) => view.rep.get(leaf) !== undefined));

  const leaf = (id: string): Block => {
    const node = topology.nodes.get(id) as NetNode;
    const size = nodeSize(node, isGroup(topology, id));
    return {
      ...size,
      draw: (x, y, w, h) => {
        out.nodes[id] = { x: x + (w - size.w) / 2, y: y + (h - size.h) / 2, ...size };
      },
    };
  };

  const padded = (inner: Block, pad: { side: number; top: number; bottom: number }, record: (box: Box) => void): Block => ({
    w: inner.w + pad.side * 2,
    h: inner.h + pad.top + pad.bottom,
    draw: (x, y, w, h) => {
      record({ x, y, w, h });
      inner.draw(x + pad.side, y + pad.top, w - pad.side * 2, h - pad.top - pad.bottom);
    },
  });

  const stack = (blocks: Block[], horizontal: boolean, justify: string | undefined): Block => {
    const main = (b: Block) => (horizontal ? b.w : b.h);
    const cross = (b: Block) => (horizontal ? b.h : b.w);
    const total = blocks.reduce((sum, b) => sum + main(b), 0) + GAP * Math.max(0, blocks.length - 1);
    const thick = Math.max(0, ...blocks.map(cross));
    return {
      w: horizontal ? total : thick,
      h: horizontal ? thick : total,
      draw: (x, y, w, h) => {
        const room = (horizontal ? w : h) - total;
        const spread = justify === "spread" && blocks.length > 0 ? room / blocks.length : 0;
        let at = (horizontal ? x : y) + (justify === "spread" ? spread / 2 : justify === "start" ? 0 : justify === "end" ? room : room / 2);
        for (const block of blocks) {
          if (horizontal) block.draw(at, y, block.w, h);
          else block.draw(x, at, w, block.h);
          at += main(block) + GAP + spread;
        }
      },
    };
  };

  const bus = (owner: string, rows: [string[], string[]]): Block | null => {
    const [above, below] = rows.map((ids) => stack(ids.filter(shown).map(leaf), true, "center"));
    const members = rows.flat().filter(shown);
    if (members.length === 0 || above === undefined || below === undefined) return null;
    const w = Math.max(above.w, below.w);
    return {
      w,
      h: above.h + BUS_GAP + below.h,
      draw: (x, y, width, height) => {
        const top = y + (height - (above.h + BUS_GAP + below.h)) / 2;
        above.draw(x, top, width, above.h);
        below.draw(x, top + above.h + BUS_GAP, width, below.h);
        const boxes = members.map((id) => out.nodes[id] as Box);
        out.buses.push({
          id: `${owner}:bus`,
          y: top + above.h + BUS_GAP / 2,
          x1: Math.min(...boxes.map((b) => b.x + b.w / 2)) - 24,
          x2: Math.max(...boxes.map((b) => b.x + b.w / 2)) + 24,
          members,
        });
      },
    };
  };

  const block = (item: Item, owner: string, depth: number): Block | null => {
    if (typeof item === "string") {
      if (!shown(item)) return null;
      const node = topology.nodes.get(item);
      if (node?.arrange === undefined || !expanded.has(item)) return leaf(item);
      const inner = block(node.arrange, item, depth + 1);
      return inner === null ? null : padded(inner, FRAME, (box) => out.frames.push({ id: item, box, depth }));
    }
    if ("lane" in item) {
      const inner = block(item.items, owner, depth);
      return inner === null ? null : padded(inner, LANE, (box) => out.lanes.push({ id: `${owner}:${item.lane}`, kind: item.lane, box }));
    }
    if ("bus" in item) return bus(owner, item.bus);
    const horizontal = "row" in item;
    const blocks = (horizontal ? item.row : item.col).map((child) => block(child, owner, depth)).filter((b): b is Block => b !== null);
    return blocks.length === 0 ? null : stack(blocks, horizontal, item.justify);
  };

  const root = block(topology.network.root as Arrange, "", 0);
  if (root === null) return out;
  root.draw(CANVAS_PAD, CANVAS_PAD, root.w, root.h);
  out.frames.sort((a, b) => a.depth - b.depth);
  out.canvas = { x: 0, y: 0, w: root.w + CANVAS_PAD * 2, h: root.h + CANVAS_PAD * 2 };
  return out;
}
