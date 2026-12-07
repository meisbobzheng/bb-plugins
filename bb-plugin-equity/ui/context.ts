import { createContext, useContext } from "react";
import type { Change } from "../changes";
import type { EquityData, Mark, PricePoint } from "../engine/model";

export type Tab = "overview" | "grants" | "scenarios" | "taxes" | "timeline" | "secondary" | "learn";
export type Basis = "preferred" | "fmv" | "secondary";

export const TABS: readonly { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "grants", label: "Grants" },
  { id: "scenarios", label: "Scenarios" },
  { id: "taxes", label: "Taxes" },
  { id: "timeline", label: "Timeline" },
  { id: "secondary", label: "Secondary" },
  { id: "learn", label: "Learn" },
];

export interface AskOptions {
  files?: readonly File[];
  send?: boolean;
}

export interface EquityContextValue {
  data: EquityData;
  on: string;
  basis: Basis;
  setBasis: (basis: Basis) => void;
  basisPrice: number;
  fmv: PricePoint | null;
  mark: Mark | null;
  save: (next: EquityData) => Promise<void>;
  apply: (changes: readonly Change[]) => Promise<void>;
  goTo: (tab: Tab, focus?: string) => void;
  focus: string | null;
  ask: (prompt: string, options?: AskOptions) => void;
}

export const EquityContext = createContext<EquityContextValue | null>(null);

export function useEquity(): EquityContextValue {
  const value = useContext(EquityContext);
  if (value === null) throw new Error("useEquity outside the Equity page");
  return value;
}
