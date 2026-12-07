import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { addMonths, isIsoDay } from "../../engine/dates";
import { count, money, parseAmount } from "../../engine/format";
import { GRANT_TYPES, isOption, type Company, type EquityData, type Grant, type GrantType, type Lot } from "../../engine/model";
import { exerciseCost } from "../../engine/scenarios";
import { holding } from "../../engine/vesting";
import { errorMessage } from "../state";

type Fields<K extends string> = Record<K, string>;

const num = (text: string) => parseAmount(text);
const text = (value: number) => (Number.isFinite(value) ? String(value) : "");
const ID = () => Date.now().toString(36);

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={wide ? "wide" : undefined}>
      {label}
      {children}
    </label>
  );
}

function Input({ value, onChange, invalid, ...rest }: { value: string; onChange: (value: string) => void; invalid?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return <input className="eq-dialog-input" value={value} aria-invalid={invalid || undefined} onChange={(event) => onChange(event.target.value)} {...rest} />;
}

function Shell({ title, description, open, onClose, onSubmit, error, busy, children, extra }: { title: string; description: string; open: boolean; onClose: () => void; onSubmit: () => Promise<void>; error: string | null; busy: boolean; children: ReactNode; extra?: ReactNode }) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onSubmit();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="eq-dialog-grid">{children}</div>
          {error === null ? null : (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            {extra}
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function useSubmit(onClose: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<string | null>) => {
    setError(null);
    setBusy(true);
    try {
      const problem = await work();
      if (typeof problem === "string") setError(problem);
      else onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run };
}

const grantFields = (grant: Grant | null, on: string): Fields<"id" | "label" | "type" | "grantDate" | "shares" | "strike" | "vestStart" | "vestMonths" | "cliffMonths" | "vestEvery" | "expiration" | "window"> => ({
  id: grant?.id ?? "",
  label: grant?.label ?? "",
  type: grant?.type ?? "ISO",
  grantDate: grant?.grantDate ?? on,
  shares: grant === null ? "" : text(grant.shares),
  strike: grant === null ? "" : text(grant.strike),
  vestStart: grant?.vestStart ?? "",
  vestMonths: text(grant?.vestMonths ?? 48),
  cliffMonths: text(grant?.cliffMonths ?? 12),
  vestEvery: text(grant?.vestEvery ?? 1),
  expiration: grant?.expiration ?? "",
  window: text(grant?.exerciseWindowDays ?? 90),
});

export function GrantDialog({ data, grant, on, open, onClose, save }: { data: EquityData; grant: Grant | null; on: string; open: boolean; onClose: () => void; save: (next: EquityData) => Promise<void> }) {
  const [fields, setFields] = useState(() => grantFields(grant, on));
  const [doubleTrigger, setDoubleTrigger] = useState(grant?.doubleTrigger ?? true);
  const [lots, setLots] = useState<Lot[]>(grant?.lots ?? []);
  const { error, busy, run } = useSubmit(onClose);
  const set = (key: keyof typeof fields) => (value: string) => setFields((current) => ({ ...current, [key]: value }));
  const type = fields.type as GrantType;
  const shares = num(fields.shares);
  const strike = type === "RSU" ? 0 : num(fields.strike);
  const dates = { grantDate: fields.grantDate, vestStart: fields.vestStart || fields.grantDate, expiration: fields.expiration || addMonths(fields.grantDate, 120) };
  const ints = { vestMonths: Number(fields.vestMonths), cliffMonths: Number(fields.cliffMonths), vestEvery: Number(fields.vestEvery), window: Number(fields.window) };
  const submit = () =>
    run(async () => {
      const id = fields.id.trim();
      if (id === "") return "Give the grant a short id, like ISO-24.";
      if (data.grants.some((other) => other.id === id && other !== grant)) return `Another grant is already called ${id}.`;
      if (shares === null || shares <= 0) return "Enter the number of shares granted.";
      if (strike === null || strike < 0) return type === "RSA" ? "Enter the price you paid per share (0 if none)." : "Enter the strike price.";
      if (!Object.values(dates).every(isIsoDay)) return "Dates must look like 2026-12-31.";
      if (!Object.values(ints).every((value) => Number.isInteger(value) && value >= 0) || ints.vestEvery < 1) return "Vesting months, cliff and window must be whole numbers.";
      const next: Grant = {
        id,
        label: fields.label.trim(),
        type,
        grantDate: dates.grantDate,
        shares,
        strike,
        vestStart: dates.vestStart,
        vestMonths: ints.vestMonths,
        cliffMonths: Math.min(ints.cliffMonths, ints.vestMonths),
        vestEvery: ints.vestEvery,
        doubleTrigger: type === "RSU" && doubleTrigger,
        expiration: dates.expiration,
        exerciseWindowDays: ints.window,
        lots,
      };
      await save({ ...data, grants: grant === null ? [...data.grants, next] : data.grants.map((other) => (other === grant ? next : other)) });
      return null;
    });
  const remove = () =>
    run(async () => {
      if (grant === null) return null;
      await save({ ...data, grants: data.grants.filter((other) => other !== grant) });
      return null;
    });
  return (
    <Shell
      title={grant === null ? "Add a grant" : `Edit ${grant.id}`}
      description="Copy these from your grant agreement or Carta. Vesting is counted from the vesting start date."
      open={open}
      onClose={onClose}
      onSubmit={submit}
      error={error}
      busy={busy}
      extra={
        grant === null ? null : (
          <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={() => void remove()}>
            Delete grant
          </Button>
        )
      }
    >
      <Field label="Id">
        <Input value={fields.id} onChange={set("id")} placeholder="ISO-24" autoFocus />
      </Field>
      <Field label="Type">
        <select className="eq-dialog-input" value={fields.type} onChange={(event) => set("type")(event.target.value)}>
          {GRANT_TYPES.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Label" wide>
        <Input value={fields.label} onChange={set("label")} placeholder="New hire, refresh, promotion…" />
      </Field>
      <Field label="Grant date">
        <Input type="date" value={fields.grantDate} onChange={set("grantDate")} invalid={!isIsoDay(fields.grantDate)} />
      </Field>
      <Field label="Shares">
        <Input inputMode="numeric" value={fields.shares} onChange={set("shares")} invalid={fields.shares !== "" && shares === null} />
      </Field>
      {type === "RSU" ? (
        <label className="check wide">
          <input type="checkbox" checked={doubleTrigger} onChange={(event) => setDoubleTrigger(event.target.checked)} />
          Double-trigger: settles only at a liquidity event
        </label>
      ) : (
        <Field label={type === "RSA" ? "Price paid per share" : "Strike price"}>
          <Input inputMode="decimal" value={fields.strike} onChange={set("strike")} invalid={fields.strike !== "" && strike === null} />
        </Field>
      )}
      <Field label="Vesting start">
        <Input type="date" value={fields.vestStart} onChange={set("vestStart")} placeholder={fields.grantDate} />
      </Field>
      <Field label="Vesting months">
        <Input inputMode="numeric" value={fields.vestMonths} onChange={set("vestMonths")} />
      </Field>
      <Field label="Cliff months">
        <Input inputMode="numeric" value={fields.cliffMonths} onChange={set("cliffMonths")} />
      </Field>
      <Field label="Vests every">
        <select className="eq-dialog-input" value={fields.vestEvery} onChange={(event) => set("vestEvery")(event.target.value)}>
          <option value="1">Month</option>
          <option value="3">Quarter</option>
          <option value="12">Year</option>
        </select>
      </Field>
      {isOption(type) ? (
        <>
          <Field label="Expires">
            <Input type="date" value={fields.expiration} onChange={set("expiration")} placeholder={addMonths(fields.grantDate, 120)} />
          </Field>
          <Field label="Days to exercise after leaving">
            <Input inputMode="numeric" value={fields.window} onChange={set("window")} />
          </Field>
        </>
      ) : null}
      {lots.length === 0 ? null : (
        <div className="wide">
          <div className="text-xs text-muted-foreground">{type === "RSA" ? "Purchases" : "Exercises"}</div>
          {lots.map((lot) => (
            <div key={lot.id} className="flex items-center justify-between border-b border-border py-1.5 text-sm">
              <span>
                {count(lot.shares)} on {lot.date} at {money(lot.fmv, 2)} FMV{lot.election83b === null ? "" : ` · 83(b) ${lot.election83b}`}
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setLots(lots.filter((other) => other !== lot))}>
                Remove
              </Button>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}

export function ExerciseDialog({ data, grant, on, open, onClose, save }: { data: EquityData; grant: Grant; on: string; open: boolean; onClose: () => void; save: (next: EquityData) => Promise<void> }) {
  const entry = holding(grant, on);
  const fmvOn = (date: string) => [...data.company.fmv].sort((a, b) => b.date.localeCompare(a.date)).find((point) => point.date <= date)?.price ?? grant.strike;
  const [date, setDate] = useState(on);
  const [shares, setShares] = useState(text(entry.vestedOptions || grant.shares - entry.owned));
  const [fmv, setFmv] = useState(text(fmvOn(on)));
  const [election, setElection] = useState("");
  const { error, busy, run } = useSubmit(onClose);
  const amount = num(shares);
  const price = num(fmv);
  const unexercised = grant.shares - entry.owned;
  const early = amount !== null && amount > entry.vestedOptions;
  const preview = amount !== null && amount > 0 && amount <= unexercised && date === on ? exerciseCost(data, on, [{ grantId: grant.id, shares: amount }]) : null;
  const submit = () =>
    run(async () => {
      if (!isIsoDay(date)) return "Enter the exercise date.";
      if (amount === null || !Number.isInteger(amount) || amount <= 0) return "Enter a whole number of shares.";
      if (amount > unexercised) return `Only ${count(unexercised)} shares are left to exercise.`;
      if (price === null || price < 0) return "Enter the fair market value per share on the exercise date.";
      if (election !== "" && !isIsoDay(election)) return "The 83(b) date must look like 2026-12-31.";
      const lot: Lot = { id: `lot-${ID()}`, date, shares: amount, fmv: price, election83b: election === "" ? null : election };
      await save({ ...data, grants: data.grants.map((other) => (other === grant ? { ...other, lots: [...other.lots, lot].sort((a, b) => a.date.localeCompare(b.date)) } : other)) });
      return null;
    });
  return (
    <Shell title={`Record an ${grant.type === "RSA" ? "purchase" : "exercise"} of ${grant.id}`} description={`${count(entry.vestedOptions)} vested and ${count(unexercised)} total left to exercise at ${money(grant.strike, 2)}.`} open={open} onClose={onClose} onSubmit={submit} error={error} busy={busy}>
      <Field label="Date">
        <Input
          type="date"
          value={date}
          onChange={(value) => {
            setDate(value);
            if (isIsoDay(value)) setFmv(text(fmvOn(value)));
          }}
        />
      </Field>
      <Field label="Shares">
        <Input inputMode="numeric" value={shares} onChange={setShares} invalid={shares !== "" && amount === null} />
      </Field>
      <Field label="FMV per share that day (409A)">
        <Input inputMode="decimal" value={fmv} onChange={setFmv} />
      </Field>
      <Field label={early ? "83(b) filed on (due within 30 days)" : "83(b) filed on (early exercise only)"}>
        <Input type="date" value={election} onChange={setElection} />
      </Field>
      {preview === null ? null : (
        <p className="wide text-sm text-muted-foreground">
          Strike {money(preview.strike)} · spread {money(preview.bargain)} · estimated extra tax {money(preview.tax.total)}
          {preview.tax.amt + preview.tax.stateAmt >= 1 ? ` (AMT ${money(preview.tax.amt + preview.tax.stateAmt)})` : ""}
        </p>
      )}
      {early ? <p className="wide text-sm text-warning-text">This exercises unvested shares. File an 83(b) election within 30 days or each vest is taxed as it happens.</p> : null}
    </Shell>
  );
}

type SeriesRow = { id: string; name: string; shares: string; issuePrice: string; multiple: string; participating: boolean };
type FmvRow = { date: string; price: string };

export function CompanyDialog({ data, open, onClose, save }: { data: EquityData; open: boolean; onClose: () => void; save: (next: EquityData) => Promise<void> }) {
  const company = data.company;
  const [name, setName] = useState(company.name);
  const [common, setCommon] = useState(company.commonShares ? text(company.commonShares) : "");
  const [round, setRound] = useState(company.preferred.round);
  const [prefPrice, setPrefPrice] = useState(company.preferred.price ? text(company.preferred.price) : "");
  const [prefDate, setPrefDate] = useState(company.preferred.date);
  const [series, setSeries] = useState<SeriesRow[]>(company.series.map((item) => ({ ...item, shares: text(item.shares), issuePrice: text(item.issuePrice), multiple: text(item.multiple) })));
  const [fmv, setFmv] = useState<FmvRow[]>(company.fmv.map((point) => ({ date: point.date, price: text(point.price) })));
  const { error, busy, run } = useSubmit(onClose);
  const patchSeries = (index: number, patch: Partial<SeriesRow>) => setSeries(series.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const patchFmv = (index: number, patch: Partial<FmvRow>) => setFmv(fmv.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const submit = () =>
    run(async () => {
      const commonShares = common === "" ? 0 : num(common);
      const price = prefPrice === "" ? 0 : num(prefPrice);
      if (commonShares === null || commonShares < 0) return "Common shares must be a number.";
      if (price === null || price < 0) return "The preferred price must be a number.";
      if (prefDate !== "" && !isIsoDay(prefDate)) return "The round date must look like 2026-08-12.";
      const parsedSeries: Company["series"] = [];
      for (const row of series) {
        const values = { shares: num(row.shares), issuePrice: num(row.issuePrice), multiple: num(row.multiple || "1") };
        if (row.name.trim() === "" || values.shares === null || values.issuePrice === null || values.multiple === null) return `Fill in every field for ${row.name || "each series"}.`;
        parsedSeries.push({ id: row.id, name: row.name.trim(), shares: values.shares, issuePrice: values.issuePrice, multiple: values.multiple, participating: row.participating });
      }
      const parsedFmv: Company["fmv"] = [];
      for (const row of fmv) {
        const value = num(row.price);
        if (!isIsoDay(row.date) || value === null) return "Every 409A row needs a date and a price.";
        parsedFmv.push({ date: row.date, price: value });
      }
      await save({
        ...data,
        company: { name: name.trim(), commonShares, series: parsedSeries, preferred: { round: round.trim(), price, date: prefDate }, fmv: parsedFmv.sort((a, b) => a.date.localeCompare(b.date)) },
      });
      return null;
    });
  return (
    <Shell title="Company and cap table" description="The waterfall pays each series its preference before common. Common shares include outstanding options, RSUs and the unissued pool." open={open} onClose={onClose} onSubmit={submit} error={error} busy={busy}>
      <Field label="Company name">
        <Input value={name} onChange={setName} />
      </Field>
      <Field label="Common shares (fully diluted)">
        <Input inputMode="numeric" value={common} onChange={setCommon} placeholder="24,000,000" />
      </Field>
      <Field label="Last round">
        <Input value={round} onChange={setRound} placeholder="Series C" />
      </Field>
      <Field label="Preferred price per share">
        <Input inputMode="decimal" value={prefPrice} onChange={setPrefPrice} />
      </Field>
      <Field label="Round date">
        <Input type="date" value={prefDate} onChange={setPrefDate} />
      </Field>
      <div className="wide">
        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
          Preferred series
          <Button type="button" variant="ghost" size="sm" onClick={() => setSeries([...series, { id: `s-${ID()}`, name: "", shares: "", issuePrice: "", multiple: "1", participating: false }])}>
            Add series
          </Button>
        </div>
        {series.map((row, index) => (
          <div key={row.id} className="mb-1.5 grid grid-cols-[1.2fr_1fr_0.8fr_0.5fr_auto_auto] items-center gap-1.5">
            <Input aria-label="Series name" value={row.name} onChange={(value) => patchSeries(index, { name: value })} placeholder="Series A" />
            <Input aria-label="Shares" inputMode="numeric" value={row.shares} onChange={(value) => patchSeries(index, { shares: value })} placeholder="Shares" />
            <Input aria-label="Issue price" inputMode="decimal" value={row.issuePrice} onChange={(value) => patchSeries(index, { issuePrice: value })} placeholder="Price" />
            <Input aria-label="Preference multiple" inputMode="decimal" value={row.multiple} onChange={(value) => patchSeries(index, { multiple: value })} placeholder="1x" />
            <label className="check" title="Participating preferred">
              <input type="checkbox" checked={row.participating} onChange={(event) => patchSeries(index, { participating: event.target.checked })} />
              Part.
            </label>
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${row.name || "series"}`} onClick={() => setSeries(series.filter((_, at) => at !== index))}>
              ×
            </Button>
          </div>
        ))}
      </div>
      <div className="wide">
        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
          409A valuations
          <Button type="button" variant="ghost" size="sm" onClick={() => setFmv([...fmv, { date: "", price: "" }])}>
            Add 409A
          </Button>
        </div>
        {fmv.map((row, index) => (
          <div key={index} className="mb-1.5 grid grid-cols-[1fr_1fr_auto] items-center gap-1.5">
            <Input aria-label="409A date" type="date" value={row.date} onChange={(value) => patchFmv(index, { date: value })} />
            <Input aria-label="409A price" inputMode="decimal" value={row.price} onChange={(value) => patchFmv(index, { price: value })} placeholder="Price per share" />
            <Button type="button" variant="ghost" size="sm" aria-label="Remove 409A" onClick={() => setFmv(fmv.filter((_, at) => at !== index))}>
              ×
            </Button>
          </div>
        ))}
      </div>
    </Shell>
  );
}
