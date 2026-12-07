import { useState } from "react";
import { yearOf } from "../../engine/dates";
import type { Profile } from "../../engine/model";
import { TAXES_REVIEWED } from "../../engine/setup";
import { tablesFor } from "../../engine/tables";
import { Seg } from "../kit";
import { useSetup } from "./context";
import { Field, FieldShell, StepHeader, StepNav } from "./fields";

type Amount = "wages" | "otherIncome" | "amtCredit";

const FILING = [
  { id: "single", label: "Single" },
  { id: "joint", label: "Married filing jointly" },
] as const;
const STATES = [
  { id: "CA", label: "California" },
  { id: "none", label: "No state income tax" },
  { id: "other", label: "Other" },
] as const;

export function TaxesStep() {
  const { data, on, update, confirm } = useSetup();
  const { profile } = data;
  const [other, setOther] = useState(false);
  const year = yearOf(on);
  const { tables, exact } = tablesFor(year);
  const edit = (mutate: (draft: Profile) => void) => void update((draft) => mutate(draft.profile));
  const amount = (key: Amount) => (value: string | number | null) => edit((draft) => { draft[key] = typeof value === "number" ? value : 0; });
  const rules = profile.state === "CA" ? "Federal and California rules" : "Federal rules";
  return (
    <div className="ob-view">
      <StepHeader title={`Your ${year} tax picture`}>Used for marginal rates and AMT. Nothing leaves this machine.</StepHeader>
      <div className="eq-card">
        <FieldShell label="Filing status">
          <Seg label="Filing status" value={profile.filing} options={FILING} onChange={(filing) => edit((draft) => { draft.filing = filing; })} />
        </FieldShell>
        <div style={{ marginTop: 18 }}>
          <FieldShell label="State">
            <Seg
              label="State"
              value={other ? "other" : profile.state}
              options={STATES}
              onChange={(state) => {
                setOther(state === "other");
                edit((draft) => { draft.state = state === "other" ? "none" : state; });
              }}
            />
            {other ? (
              <div className="eq-callout info" style={{ marginTop: 10, padding: "10px 12px" }}>
                <div>
                  <b>Other states aren't modeled yet;</b> we'll leave state tax out.
                </div>
              </div>
            ) : null}
          </FieldShell>
        </div>
        <div className="ob-form" style={{ marginTop: 18 }}>
          <Field label="Wages" help="wages" kind="money" value={profile.wages} placeholder="0" hint="W-2 box 1, or salary plus bonus" onCommit={amount("wages")} />
          <Field label="Other income" help="otherIncome" kind="money" value={profile.otherIncome} placeholder="0" hint="Interest, dividends, gains, a spouse's income if joint" onCommit={amount("otherIncome")} />
          <Field
            wide
            label="AMT credit carryforward"
            help="amtCredit"
            kind="money"
            value={profile.amtCredit}
            placeholder="0"
            hint="Not sure? It's on last year's Form 8801 line 26; leave 0 if you never paid AMT."
            onCommit={amount("amtCredit")}
          />
        </div>
      </div>
      <div className="xs faint" style={{ padding: "0 4px" }}>
        Estimates, not tax advice. {exact ? `${rules} for the ${year} tax year.` : `${year} tables aren't in yet, so this uses ${rules.toLowerCase()} for ${tables.year}.`}
      </div>
      <StepNav onNext={() => confirm(TAXES_REVIEWED)} />
    </div>
  );
}
