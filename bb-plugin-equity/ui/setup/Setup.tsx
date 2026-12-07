import { useCallback, useMemo, useRef, useState } from "react";
import type { Change } from "../../changes";
import type { EquityData, SetupStep } from "../../engine/model";
import { reviewSetup, SETUP_STEPS, stepStatus, type SetupReview } from "../../engine/setup";
import { convertExtraction, type Extraction, type Selection } from "../../extraction";
import { AssistantPanel, toAttachment, type AskRequest } from "../Assistant";
import type { AskOptions } from "../context";
import { Logo } from "../Logo";
import { errorMessage, useEquityRpc } from "../state";
import "../onboarding.css";
import { CompanyStep } from "./Company";
import { SetupContext, type SetupContextValue } from "./context";
import { ExercisesStep } from "./Exercises";
import { GrantsStep } from "./Grants";
import { ImportReview, Reading } from "./Import";
import { ReviewStep } from "./Review";
import { StartStep } from "./Start";
import { TaxesStep } from "./Taxes";

const STEPS: Record<Exclude<SetupStep, "start">, () => React.ReactNode> = { company: CompanyStep, grants: GrantsStep, exercises: ExercisesStep, taxes: TaxesStep, review: ReviewStep };

const SUGGESTIONS: Record<SetupStep, readonly string[]> = {
  start: ["What should I gather first?", "Interview me to set this up", "How do I export from Carta?"],
  company: ["Look up my company's last round", "What's a 409A?", "How do I estimate fully diluted shares?"],
  grants: ["Was this a refresh grant?", "What's the $100K ISO limit?", "Did I early exercise?"],
  exercises: ["Where is the FMV on my Form 3921?", "Did I need an 83(b)?", "What did exercising cost me in tax?"],
  taxes: ["Where's my AMT credit?", "Does filing jointly change AMT?", "What if I move states?"],
  review: ["What's still missing?", "Is anything inconsistent?", "What should I do before Dec 31?"],
};

const GATHER = ["Grant notices or Carta grant pages", "Carta portfolio page (409A and last round)", "Form 3921s and 83(b) letters for exercises", "Last year's tax return, for an AMT credit"];

type ImportState = { status: "reading"; files: string[] } | { status: "ready"; files: string[]; extraction: Extraction } | { status: "error"; files: string[]; error: string } | null;

function Checks({ review, step, onReview }: { review: SetupReview; step: SetupStep; onReview: () => void }) {
  if (step === "start") {
    return (
      <div className="ob-review">
        <div className="ob-rv-h">What to gather</div>
        <ul className="ob-list">
          {GATHER.map((item) => (
            <li key={item} className="info">
              {item}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const missing = review.items.filter((item) => item.step === step && item.status === "missing");
  const findings = review.findings.filter((finding) => finding.step === step);
  return (
    <div className="ob-review">
      <div className="ob-rv-h">{missing.length + findings.length === 0 ? "This step looks complete" : "Checks on this step"}</div>
      {missing.length + findings.length === 0 ? null : (
        <ul className="ob-list">
          {missing.map((item) => (
            <li key={item.key} className="warn">
              Missing: {item.label}
            </li>
          ))}
          {findings.map((finding) => (
            <li key={finding.key} className={finding.level === "warning" ? "warn" : "info"}>
              {finding.message}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="eq-btn gh sm" style={{ alignSelf: "flex-start" }} onClick={onReview}>
        Review with assistant
      </button>
    </div>
  );
}

export function SetupFlow({ data, on, save, apply, onDone, loadDemo }: { data: EquityData; on: string; save: (next: EquityData) => Promise<void>; apply: (changes: readonly Change[], messageId?: string) => Promise<void>; onDone: () => void; loadDemo: () => Promise<void> }) {
  const rpc = useEquityRpc();
  const latest = useRef(data);
  latest.current = data;
  const [request, setRequest] = useState<AskRequest | null>(null);
  const [importing, setImporting] = useState<ImportState>(null);
  const review = useMemo(() => reviewSetup(data, on), [data, on]);
  const step = data.setup.step;
  const index = SETUP_STEPS.findIndex((item) => item.id === step);

  const update = useCallback(
    async (mutate: (draft: EquityData) => void) => {
      const draft = structuredClone(latest.current);
      mutate(draft);
      latest.current = draft;
      await save(draft);
    },
    [save],
  );
  const go = useCallback((next: SetupStep) => void update((draft) => void (draft.setup.step = next)), [update]);
  const ask = useCallback((prompt: string, options: AskOptions = {}) => setRequest({ nonce: Date.now() + Math.random(), prompt, files: options.files ?? [], send: options.send ?? false }), []);

  const value = useMemo<SetupContextValue>(
    () => ({
      data,
      on,
      review,
      step,
      save,
      update,
      apply: (changes) => apply(changes),
      go,
      next: () => go(SETUP_STEPS[Math.min(index + 1, SETUP_STEPS.length - 1)]!.id),
      back: () => go(SETUP_STEPS[Math.max(index - 1, 0)]!.id),
      ask,
      setEstimate: (key, estimated) => update((draft) => void (draft.setup.estimates = estimated ? [...new Set([...draft.setup.estimates, key])] : draft.setup.estimates.filter((item) => item !== key))),
      confirm: (key) => update((draft) => void (draft.setup.confirmed = [...new Set([...draft.setup.confirmed, key])])),
      finish: async () => {
        await update((draft) => void (draft.setup.status = "done"));
        onDone();
      },
      later: async () => {
        await update((draft) => void (draft.setup.status = "done"));
        onDone();
      },
      loadDemo,
    }),
    [data, on, review, step, save, update, apply, go, index, ask, onDone, loadDemo],
  );

  const readFiles = async (files: File[]) => {
    const names = files.map((file) => file.name);
    setImporting({ status: "reading", files: names });
    try {
      const { extraction } = await rpc.call("import_extract", { files: await Promise.all(files.map(toAttachment)) });
      setImporting({ status: "ready", files: names, extraction });
    } catch (cause) {
      setImporting({ status: "error", files: names, error: errorMessage(cause) });
    }
  };

  const accept = async (extraction: Extraction, selection: Selection, then: "review" | "company") => {
    const { changes, problems } = convertExtraction(extraction, latest.current, selection);
    if (changes.length > 0) await apply(changes);
    if (problems.length > 0 && changes.length === 0) return problems;
    setImporting(null);
    go(then);
    return problems;
  };

  const reviewStep = () => {
    const label = SETUP_STEPS[index]?.label ?? step;
    const lines = [...review.items.filter((item) => item.step === step && item.status === "missing").map((item) => `- Missing: ${item.label}`), ...review.findings.filter((finding) => finding.step === step).map((finding) => `- ${finding.message}`)];
    ask(`Review my ${label} step. ${lines.length === 0 ? "The plugin's checks found nothing missing." : `The plugin's checks found:\n${lines.join("\n")}`}\nTell me what to fix and where to find anything missing, and ask me up to three follow-up questions.`, { send: true });
  };

  let main: React.ReactNode;
  if (importing?.status === "reading") main = <Reading files={importing.files} />;
  else if (importing?.status === "ready") main = <ImportReview files={importing.files} extraction={importing.extraction} onAccept={accept} onCancel={() => setImporting(null)} />;
  else if (step === "start") {
    main = (
      <>
        {importing?.status === "error" ? (
          <div className="eq-callout" role="alert">
            <div>
              <b>Couldn't read {importing.files.join(", ")}</b>
              <p className="small muted">{importing.error}</p>
            </div>
          </div>
        ) : null}
        <StartStep onFiles={(files) => void readFiles(files)} />
      </>
    );
  } else {
    const View = STEPS[step];
    main = <View />;
  }

  return (
    <SetupContext.Provider value={value}>
      <div className="eq">
        <main className="eq-main">
          <div className="eq-inner" style={{ maxWidth: 1320 }}>
            <div className="eq-top">
              <div className="eq-brand">
                <Logo />
                Equity <span>·</span> Set up
              </div>
              <button type="button" className="eq-link" style={{ marginTop: 0 }} onClick={() => void value.later()}>
                Exit setup
              </button>
            </div>
            <div className="ob-prog">
              <div className="ob-segs" aria-hidden>
                {SETUP_STEPS.map((item, at) => {
                  const status = item.id === "start" ? (at < index ? "done" : "") : stepStatus(review, item.id);
                  return <i key={item.id} className={at === index ? "on" : at < index ? (status === "done" ? "done" : "gaps") : ""} />;
                })}
              </div>
              <span className="ob-prog-t">
                <b>
                  Step {index + 1} of {SETUP_STEPS.length}
                </b>
                · {review.percent}% complete ·
                <span className="ob-saved">
                  <i />
                  saved
                </span>
              </span>
            </div>
            <div className="ob-body">
              <nav className="ob-rail" aria-label="Setup steps">
                {SETUP_STEPS.map((item, at) => {
                  const status = item.id === "start" ? "done" : stepStatus(review, item.id);
                  const state = at === index ? "on" : status === "done" ? "done" : status === "missing" && at > index ? "" : "gaps";
                  const sub = item.id === "start" ? "" : review.items.filter((entry) => entry.step === item.id && entry.status === "missing").length > 0 ? "Has gaps" : status === "estimate" ? "Estimates to confirm" : status === "warning" ? "Check this" : status === "done" ? "Done" : "";
                  return (
                    <button key={item.id} type="button" className={state} aria-current={at === index ? "step" : undefined} onClick={() => go(item.id)}>
                      <span className="ob-n">{state === "done" && at !== index ? "✓" : at + 1}</span>
                      <span>
                        <span className="t">{item.label}</span>
                        {sub === "" ? null : <span className="s">{sub}</span>}
                      </span>
                    </button>
                  );
                })}
              </nav>
              <div className="ob-main">{main}</div>
              <div style={{ gridArea: "dock", minWidth: 0 }}>
                <AssistantPanel
                  variant="dock"
                  title="Setup assistant"
                  context={`Setup: ${SETUP_STEPS[index]?.label ?? step} step`}
                  request={request}
                  onApply={(changes, messageId) => apply(changes, messageId)}
                  intro="I can explain any field, look up your company's public funding info, and turn what you tell me into entries you approve."
                  top={<Checks review={review} step={step} onReview={reviewStep} />}
                  suggestions={SUGGESTIONS[step]}
                />
              </div>
            </div>
          </div>
        </main>
      </div>
    </SetupContext.Provider>
  );
}
