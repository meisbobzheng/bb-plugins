import { parseDay } from "./dates";

const MINUS = "−";

export function money(value: number, digits = 0): string {
  const rounded = Number(value.toFixed(digits));
  const text = Math.abs(rounded).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${rounded < 0 ? MINUS : ""}$${text}`;
}

export function compactMoney(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? MINUS : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(abs >= 1e10 ? 0 : 1).replace(/\.0$/, "")}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(abs >= 1e8 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (abs >= 1e3) return `${sign}$${Math.round(abs / 1e3)}K`;
  return `${sign}$${Math.round(abs)}`;
}

export const signedMoney = (value: number) => (value > 0 ? `+${money(value)}` : money(value));

export const count = (value: number) => Math.round(value).toLocaleString("en-US");

export const percent = (value: number, digits = 1) => `${value < 0 ? MINUS : "+"}${Math.abs(value * 100).toFixed(digits)}%`;

export const shortDate = (iso: string) => parseDay(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export const monthDay = (iso: string) => parseDay(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export const monthYear = (iso: string) => parseDay(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

export function relativeDays(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days > 0) return `${count(days)} days`;
  return `${count(-days)} days ago`;
}

export function parseAmount(text: string): number | null {
  const match = text.trim().replace(/[$,\s]/g, "").match(/^(-?\d*\.?\d+)([kmb])?$/i);
  if (match === null) return null;
  const scale = { k: 1e3, m: 1e6, b: 1e9 }[(match[2] ?? "").toLowerCase() as "k" | "m" | "b"] ?? 1;
  return Number(match[1]) * scale;
}
