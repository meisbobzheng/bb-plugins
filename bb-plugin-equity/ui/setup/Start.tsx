import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { LIMITS } from "../../channel";
import { useSetup } from "./context";
import { StepHeader } from "./fields";

export const IMPORT_ACCEPT = ".png,.jpg,.jpeg,.webp,.pdf,.csv,.xlsx";
const FORMATS = ["PNG", "JPG", "PDF", "CSV", "XLSX"];
const DOCUMENTS = ["Carta portfolio or grant pages", "Grant agreements and option notices", "Form 3921", "83(b) letters", "Carta exports"];
export const INTERVIEW_PROMPT = "Interview me to set up my equity. Ask one short question at a time, starting with my company, then each grant, any exercises, and my taxes. Propose changes as I answer, and mark anything you estimate.";

function Choice({ icon, title, text, action, onClick, children, tone }: { icon: ReactNode; title: ReactNode; text: string; action?: string; onClick?: () => void; children?: ReactNode; tone?: "neutral" }) {
  const body = (
    <>
      <div className="ob-ch-h">
        <div className={`ob-ic${tone === "neutral" ? " n" : ""}`}>{icon}</div>
        <div>
          <h3>{title}</h3>
          <p>{text}</p>
        </div>
      </div>
      {children}
      {action === undefined ? null : <span className="ob-go">{action} →</span>}
    </>
  );
  return onClick === undefined ? (
    <div className="eq-card ob-choice">{body}</div>
  ) : (
    <button type="button" className="eq-card ob-choice" onClick={onClick}>
      {body}
    </button>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

export function StartStep({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { go, ask, loadDemo } = useSetup();
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const take = (files: readonly File[]) => {
    if (files.length > 0) onFiles(files.slice(0, LIMITS.importFiles));
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    take(Array.from(event.dataTransfer.files));
  };
  return (
    <div className="ob-view">
      <StepHeader title="Let's get your equity in">Bring what you have. We'll read it, show you every value we found, and fill the gaps together.</StepHeader>
      <Choice icon={<Icon d="M10 13V4M6.5 7.5 10 4l3.5 3.5M4 13v2.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V13" />} title={<>Import from Carta or documents <span className="ob-pill">Fastest</span></>} text="Your local claude reads them and you review every value before anything is saved.">
        <div
          className={`ob-drop${over ? " over" : ""}`}
          role="button"
          tabIndex={0}
          onClick={() => picker.current?.click()}
          onKeyDown={(event) => (event.key === "Enter" || event.key === " " ? picker.current?.click() : undefined)}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
        >
          <span className="big">Drop files here or choose them</span>
          <div className="ob-fmts">
            {FORMATS.map((format) => (
              <span key={format}>{format}</span>
            ))}
          </div>
          <div className="ob-docs">
            {DOCUMENTS.map((document) => (
              <span key={document}>{document}</span>
            ))}
          </div>
          <input ref={picker} type="file" hidden multiple accept={IMPORT_ACCEPT} onChange={(event) => take(Array.from(event.target.files ?? []))} />
        </div>
      </Choice>
      <div className="ob-choices2">
        <Choice icon={<Icon d="M4 5h12M4 10h12M4 15h7" />} tone="neutral" title="Enter it step by step" text="Company, grants, exercises and taxes, with help on every field." action="Start with the company" onClick={() => go("company")} />
        <Choice
          icon={<Icon d="M4 14.5V5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v6A1.5 1.5 0 0 1 14.5 13H8l-4 3z" />}
          tone="neutral"
          title="Let the assistant interview me"
          text="Answer a few questions in plain words; it fills in the steps as you go."
          action="Start the interview"
          onClick={() => {
            go("company");
            ask(INTERVIEW_PROMPT, { send: true });
          }}
        />
      </div>
      <div className="ob-note">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <rect x="3" y="7" width="10" height="7" rx="2" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
        </svg>
        Everything stays on this machine, encrypted with a key in your macOS Keychain. Files are read by your local claude and not kept.
        <span className="ob-sp" />
        <button type="button" className="ob-lk faint" onClick={() => void loadDemo()}>
          Explore with demo data instead
        </button>
      </div>
    </div>
  );
}
