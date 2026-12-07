import { createContext, useContext } from "react";
import type { Change } from "../../changes";
import type { EquityData, SetupStep } from "../../engine/model";
import type { SetupReview } from "../../engine/setup";
import type { AskOptions } from "../context";

export interface SetupContextValue {
  data: EquityData;
  on: string;
  review: SetupReview;
  step: SetupStep;
  save: (next: EquityData) => Promise<void>;
  update: (mutate: (draft: EquityData) => void) => Promise<void>;
  apply: (changes: readonly Change[]) => Promise<void>;
  go: (step: SetupStep) => void;
  next: () => void;
  back: () => void;
  ask: (prompt: string, options?: AskOptions) => void;
  setEstimate: (key: string, estimated: boolean) => Promise<void>;
  confirm: (key: string) => Promise<void>;
  finish: () => Promise<void>;
  later: () => Promise<void>;
  loadDemo: () => Promise<void>;
}

export const SetupContext = createContext<SetupContextValue | null>(null);

export function useSetup(): SetupContextValue {
  const value = useContext(SetupContext);
  if (value === null) throw new Error("useSetup outside the setup flow");
  return value;
}
