const DAY_MS = 86_400_000;

export const parseDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export function today(): string {
  const now = new Date();
  return isoDay(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

export function addMonths(iso: string, months: number): string {
  const date = parseDay(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return isoDay(date);
}

export const addDays = (iso: string, days: number) => isoDay(new Date(parseDay(iso).getTime() + days * DAY_MS));

export const daysBetween = (from: string, to: string) => Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY_MS);

export function monthsBetween(from: string, to: string): number {
  const a = parseDay(from);
  const b = parseDay(to);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0);
}

export const yearOf = (iso: string) => Number(iso.slice(0, 4));

export const laterOf = (a: string, b: string) => (a > b ? a : b);

export const isIsoDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isoDay(parseDay(value)) === value;
