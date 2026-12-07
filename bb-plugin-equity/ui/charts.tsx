import { useId, useMemo, useState } from "react";
import { addMonths, parseDay } from "../engine/dates";
import { compactMoney, money } from "../engine/format";
import type { Mark, PricePoint } from "../engine/model";
import type { VestPoint } from "../engine/vesting";
import { sourceColor, useWidth } from "./kit";

const r1 = (value: number) => Math.round(value * 10) / 10;

export function smoothPath(points: readonly (readonly [number, number])[]): string {
  const n = points.length;
  if (n === 0) return "";
  if (n < 3) return `M${points.map(([x, y]) => `${r1(x)},${r1(y)}`).join("L")}`;
  const dx: number[] = [];
  const slope: number[] = [];
  const tangent: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = points[i + 1]![0] - points[i]![0];
    slope[i] = dx[i]! === 0 ? 0 : (points[i + 1]![1] - points[i]![1]) / dx[i]!;
  }
  tangent[0] = slope[0]!;
  tangent[n - 1] = slope[n - 2]!;
  for (let i = 1; i < n - 1; i += 1) tangent[i] = slope[i - 1]! * slope[i]! <= 0 ? 0 : (slope[i - 1]! + slope[i]!) / 2;
  for (let i = 0; i < n - 1; i += 1) {
    if (slope[i] === 0) {
      tangent[i] = 0;
      tangent[i + 1] = 0;
      continue;
    }
    const a = tangent[i]! / slope[i]!;
    const b = tangent[i + 1]! / slope[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      tangent[i] = k * a * slope[i]!;
      tangent[i + 1] = k * b * slope[i]!;
    }
  }
  let d = `M${r1(points[0]![0])},${r1(points[0]![1])}`;
  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i]! / 3;
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    d += `C${r1(x0 + h)},${r1(y0 + tangent[i]! * h)} ${r1(x1 - h)},${r1(y1 - tangent[i + 1]! * h)} ${r1(x1)},${r1(y1)}`;
  }
  return d;
}

export function niceStep(max: number, lines = 4): number {
  const raw = max / lines;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((step) => step >= raw) ?? raw;
}

export interface Frame {
  width: number;
  height: number;
  pad: { l: number; r: number; t: number; b: number };
  x: (t: number) => number;
  y: (v: number) => number;
}

export function makeFrame(width: number, height: number, x0: number, x1: number, y1: number, pad = { l: 4, r: 46, t: 12, b: 24 }): Frame {
  return {
    width,
    height,
    pad,
    x: (t) => pad.l + ((t - x0) / (x1 - x0 || 1)) * (width - pad.l - pad.r),
    y: (v) => pad.t + (1 - v / (y1 || 1)) * (height - pad.t - pad.b),
  };
}

function MonthAxis({ frame, from, to }: { frame: Frame; from: string; to: string }) {
  const months = Math.max(1, (parseDay(to).getTime() - parseDay(from).getTime()) / (864e5 * 30.4));
  const labels: { x: number; text: string }[] = [];
  for (let date = addMonths(`${from.slice(0, 7)}-01`, 1); date <= to; date = addMonths(date, 1)) {
    const month = Number(date.slice(5, 7)) - 1;
    if (months > 30 ? month !== 0 : months > 14 ? month % 6 !== 0 : month % 3 !== 0) continue;
    const x = frame.x(parseDay(date).getTime());
    if (x < frame.pad.l + 14 || x > frame.width - frame.pad.r - 14) continue;
    labels.push({ x, text: month === 0 ? date.slice(0, 4) : parseDay(date).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) });
  }
  return (
    <>
      {labels.map((label) => (
        <text key={label.x} x={r1(label.x)} y={frame.height - 6} textAnchor="middle">
          {label.text}
        </text>
      ))}
    </>
  );
}

export function Grid({ frame, max, step, format }: { frame: Frame; max: number; step: number; format: (value: number) => string }) {
  const lines: number[] = [];
  for (let value = 0; value <= max + 1e-9; value += step) lines.push(value);
  return (
    <>
      {lines.map((value) => (
        <g key={value}>
          <line x1={frame.pad.l} x2={frame.width - frame.pad.r} y1={r1(frame.y(value))} y2={r1(frame.y(value))} stroke="currentColor" strokeOpacity={value === 0 ? 0.14 : 0.06} />
          <text x={frame.width - frame.pad.r + 8} y={r1(frame.y(value)) + 3.5}>
            {format(value)}
          </text>
        </g>
      ))}
    </>
  );
}

export interface PriceChartProps {
  fmv: readonly PricePoint[];
  marks: readonly Mark[];
  preferred: number;
  from: string;
  to: string;
  height: number;
  variant: "area" | "dots";
  onHover?: (mark: Mark | null) => void;
}

const time = (iso: string) => parseDay(iso).getTime();

export function PriceChart({ fmv, marks, preferred, from, to, height, variant, onHover }: PriceChartProps) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const width = Math.max(300, measured);
  const gradient = useId().replace(/:/g, "");
  const [hover, setHover] = useState<Mark | null>(null);
  const x0 = time(from);
  const x1 = time(to);
  const top = Math.max(preferred, ...fmv.map((point) => point.price), ...marks.map((mark) => mark.price), 1) * 1.12;
  const step = niceStep(top);
  const max = Math.ceil(top / step) * step;
  const frame = makeFrame(width, height, x0, x1, max);
  const sorted = useMemo(() => [...marks].sort((a, b) => a.date.localeCompare(b.date)), [marks]);
  const points = sorted.map((mark) => [frame.x(time(mark.date)), frame.y(mark.price)] as const);
  const line = smoothPath(points);
  const base = frame.y(0);
  const fmvPath = [...fmv]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((point, index) => (index === 0 ? `M${r1(frame.x(time(point.date)))},${r1(frame.y(point.price))}` : `H${r1(frame.x(time(point.date)))}V${r1(frame.y(point.price))}`))
    .join("");
  const last = points.at(-1);
  const pick = (offsetX: number) => {
    if (sorted.length === 0) return;
    const t = x0 + ((offsetX - frame.pad.l) / (width - frame.pad.l - frame.pad.r)) * (x1 - x0);
    const nearest = sorted.reduce((a, b) => (Math.abs(time(b.date) - t) < Math.abs(time(a.date) - t) ? b : a));
    setHover(nearest);
    onHover?.(nearest);
  };
  const clipId = `${gradient}-clip`;
  return (
    <div className="eq-chart" ref={ref} style={{ height }}>
      {measured === 0 ? null : (
        <svg width={width} height={height} role="img" aria-label="Price per share over time">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#22c55e" stopOpacity={0.32} />
              <stop offset="1" stopColor="#22c55e" stopOpacity={0} />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x={frame.pad.l} y={0} width={width - frame.pad.l - frame.pad.r} height={height} />
            </clipPath>
          </defs>
          <Grid frame={frame} max={max} step={step} format={(value) => `$${value}`} />
          <MonthAxis frame={frame} from={from} to={to} />
          <g clipPath={`url(#${clipId})`}>
            {variant === "area" && points.length > 1 && last !== undefined ? (
              <path d={`${line}L${r1(last[0])},${r1(base)}L${r1(points[0]![0])},${r1(base)}Z`} fill={`url(#${gradient})`} />
            ) : null}
            {fmvPath === "" ? null : <path d={`${fmvPath}H${r1(frame.x(x1))}`} fill="none" stroke="var(--eq-ac)" strokeWidth={1.8} strokeLinejoin="round" />}
            {points.length > 1 ? <path d={line} fill="none" stroke={variant === "area" ? "#22c55e" : "var(--eq-tx3)"} strokeWidth={variant === "area" ? 2.4 : 1.4} strokeDasharray={variant === "area" ? undefined : "3 4"} strokeLinecap="round" /> : null}
          </g>
          {preferred > 0 ? (
            <g>
              <line x1={frame.pad.l} x2={width - frame.pad.r} y1={r1(frame.y(preferred))} y2={r1(frame.y(preferred))} stroke="var(--eq-tx2)" strokeDasharray="4 4" strokeWidth={1.2} />
              <text x={frame.pad.l + 2} y={r1(frame.y(preferred)) - 6} style={{ fill: "var(--eq-tx2)" }}>
                Preferred {money(preferred, 2)}
              </text>
            </g>
          ) : null}
          {variant === "dots"
            ? sorted.map((mark) => <circle key={mark.id} cx={r1(frame.x(time(mark.date)))} cy={r1(frame.y(mark.price))} r={hover?.id === mark.id ? 6 : 4.5} fill={sourceColor(mark.source)} stroke="var(--eq-card)" strokeWidth={2} />)
            : last !== undefined && <circle cx={r1(last[0])} cy={r1(last[1])} r={4.5} fill="#22c55e" stroke="var(--eq-card)" strokeWidth={2} />}
          {hover === null ? null : (
            <g pointerEvents="none">
              <line x1={r1(frame.x(time(hover.date)))} x2={r1(frame.x(time(hover.date)))} y1={frame.pad.t} y2={base} stroke="currentColor" strokeOpacity={0.25} />
              <circle cx={r1(frame.x(time(hover.date)))} cy={r1(frame.y(hover.price))} r={4.5} fill="var(--eq-tx)" stroke="#22c55e" strokeWidth={2} />
            </g>
          )}
          <rect
            x={frame.pad.l}
            y={0}
            width={width - frame.pad.l - frame.pad.r}
            height={height}
            fill="transparent"
            onMouseMove={(event) => pick(event.nativeEvent.offsetX)}
            onMouseLeave={() => {
              setHover(null);
              onHover?.(null);
            }}
          />
        </svg>
      )}
    </div>
  );
}

export function VestingChart({ points, from, to, on, total, height, onHover }: { points: readonly VestPoint[]; from: string; to: string; on: string; total: number; height: number; onHover?: (point: VestPoint | null) => void }) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const width = Math.max(300, measured);
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState<VestPoint | null>(null);
  const x0 = time(from);
  const x1 = time(to);
  const top = Math.max(total, 1) * 1.12;
  const step = niceStep(top);
  const max = Math.ceil(top / step) * step;
  const frame = makeFrame(width, height, x0, x1, max, { l: 4, r: 54, t: 14, b: 24 });
  const steps = points.map((point, index) => `${index === 0 ? "M" : "H"}${r1(frame.x(time(point.date)))}${index === 0 ? `,${r1(frame.y(point.vested))}` : `V${r1(frame.y(point.vested))}`}`).join("");
  const right = r1(frame.x(x1));
  const left = r1(frame.x(x0));
  const base = r1(frame.y(0));
  const ceiling = r1(frame.y(total));
  const today = r1(frame.x(time(on)));
  const pick = (offsetX: number) => {
    if (points.length === 0) return;
    const t = x0 + ((offsetX - frame.pad.l) / (width - frame.pad.l - frame.pad.r)) * (x1 - x0);
    const nearest = points.reduce((a, b) => (Math.abs(time(b.date) - t) < Math.abs(time(a.date) - t) ? b : a));
    setHover(nearest);
    onHover?.(nearest);
  };
  return (
    <div className="eq-chart" ref={ref} style={{ height }}>
      {measured === 0 ? null : (
        <svg width={width} height={height} role="img" aria-label="Value vesting over time">
          <defs>
            <linearGradient id={`${id}-v`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#22c55e" stopOpacity={0.4} />
              <stop offset="1" stopColor="#22c55e" stopOpacity={0.04} />
            </linearGradient>
            <pattern id={`${id}-u`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--eq-ac)" fillOpacity={0.08} />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--eq-ac)" strokeOpacity={0.28} strokeWidth="1.4" />
            </pattern>
          </defs>
          <Grid frame={frame} max={max} step={step} format={(value) => compactMoney(value)} />
          <MonthAxis frame={frame} from={from} to={to} />
          {steps === "" ? null : (
            <>
              <path d={`${steps}H${right}V${ceiling}H${left}Z`} fill={`url(#${id}-u)`} />
              <path d={`${steps}H${right}V${base}H${left}Z`} fill={`url(#${id}-v)`} />
              <path d={`${steps}H${right}`} fill="none" stroke="#22c55e" strokeWidth={2.2} strokeLinejoin="round" />
            </>
          )}
          <line x1={left} x2={right} y1={ceiling} y2={ceiling} stroke="var(--eq-ac)" strokeDasharray="4 4" strokeWidth={1.2} />
          <text x={left + 4} y={ceiling - 6} style={{ fill: "var(--eq-ac)" }}>
            All granted {compactMoney(total)}
          </text>
          <line x1={today} x2={today} y1={frame.pad.t} y2={base} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="2 3" />
          <text x={today + 5} y={frame.pad.t + 10} style={{ fill: "var(--eq-tx2)" }}>
            Today
          </text>
          {hover === null ? null : (
            <g pointerEvents="none">
              <line x1={r1(frame.x(time(hover.date)))} x2={r1(frame.x(time(hover.date)))} y1={frame.pad.t} y2={base} stroke="currentColor" strokeOpacity={0.25} />
              <circle cx={r1(frame.x(time(hover.date)))} cy={r1(frame.y(hover.vested))} r={4.5} fill="var(--eq-tx)" stroke="#22c55e" strokeWidth={2} />
            </g>
          )}
          <rect
            x={frame.pad.l}
            y={0}
            width={width - frame.pad.l - frame.pad.r}
            height={height}
            fill="transparent"
            onMouseMove={(event) => pick(event.nativeEvent.offsetX)}
            onMouseLeave={() => {
              setHover(null);
              onHover?.(null);
            }}
          />
        </svg>
      )}
    </div>
  );
}
