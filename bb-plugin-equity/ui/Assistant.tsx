import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Markdown } from "@get-bb/plugin-sdk/app";
import type { Change } from "../changes";
import { LIMITS } from "../channel";
import type { Attachment } from "../contract";
import type { ChatMessage } from "../store";
import { Spinner } from "./kit";
import { errorMessage, useChat } from "./state";

export interface AskRequest {
  nonce: number;
  prompt: string;
  files: readonly File[];
  send: boolean;
}

const SUGGESTIONS = ["What is my equity worth today?", "Explain AMT for my ISOs", "Should I exercise before year end?", "I exercised 2,000 ISOs today"];
const ACCEPT = ".pdf,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.xlsx";

export async function toAttachment(file: File): Promise<Attachment> {
  if (file.size > LIMITS.attachmentBytes) throw new Error(`${file.name} is larger than ${LIMITS.attachmentBytes / 1024 / 1024} MB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return { name: file.name, base64: btoa(binary) };
}

function Changes({ message, onApply, onDismiss }: { message: ChatMessage; onApply: (changes: readonly Change[]) => Promise<void>; onDismiss: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (message.changes.length === 0) return null;
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await onApply(message.changes);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="eq-changes">
      <div className="xs strong">
        {message.changes.length} proposed change{message.changes.length === 1 ? "" : "s"}
        {message.status === "applied" ? <span className="eq-st ok" style={{ marginLeft: 8 }}>Applied</span> : null}
        {message.status === "dismissed" ? <span className="eq-st wait" style={{ marginLeft: 8 }}>Dismissed</span> : null}
      </div>
      <ul>
        {message.changes.map((change, index) => (
          <li key={index}>{change.summary}</li>
        ))}
      </ul>
      {error === null ? null : <p className="eq-error">{error}</p>}
      {message.status === "pending" ? (
        <div className="eq-acts">
          <button type="button" className="eq-btn pri sm" disabled={busy} onClick={apply}>
            {busy ? <Spinner /> : null}
            Apply {message.changes.length === 1 ? "change" : "all"}
          </button>
          <button type="button" className="eq-btn gh sm" disabled={busy} onClick={onDismiss}>
            Dismiss
          </button>
        </div>
      ) : null}
    </div>
  );
}

const INTRO =
  "Ask about any term or strategy, or tell me what changed (a new grant, an exercise, a 409A, a tender offer) and I'll propose the edits for you to apply. Attach a grant agreement or Carta export to import it.";

export interface AssistantPanelProps {
  context: string;
  request: AskRequest | null;
  onApply: (changes: readonly Change[], messageId: string) => Promise<void>;
  onClose?: () => void;
  title?: string;
  intro?: ReactNode;
  top?: ReactNode;
  suggestions?: readonly string[];
  variant?: "drawer" | "dock";
}

export function AssistantPanel({ context, request, onApply, onClose, title = "Assistant", intro = INTRO, top, suggestions = SUGGESTIONS, variant = "drawer" }: AssistantPanelProps) {
  const { messages, error, refresh, rpc } = useChat();
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ available: boolean; model: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const handled = useRef<number | null>(null);

  useEffect(() => {
    rpc.call("status", null).then((result) => setStatus(result.claude), () => setStatus(null));
  }, [rpc]);

  useEffect(() => {
    const element = scroller.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [messages.length, sending]);

  const send = async (text: string, attach: readonly File[]) => {
    const message = text.trim();
    if (message === "" || sending !== null) return;
    setSending(message);
    setSendError(null);
    setDraft("");
    setFiles([]);
    try {
      const attachments = await Promise.all(attach.map(toAttachment));
      await rpc.call("chat_send", { message, attachments, context });
    } catch (cause) {
      setSendError(errorMessage(cause));
      setDraft(message);
    } finally {
      setSending(null);
      refresh();
    }
  };

  useEffect(() => {
    if (request === null || handled.current === request.nonce) return;
    handled.current = request.nonce;
    if (request.send) void send(request.prompt, request.files);
    else {
      setDraft(request.prompt);
      setFiles([...request.files]);
    }
  }, [request]);

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft, files);
    }
  };

  const clear = async () => {
    await rpc.call("chat_clear", null);
    refresh();
  };

  return (
    <aside className={variant === "dock" ? "eq-side dock" : "eq-side"} aria-label={title}>
      <div className="eq-side-h">
        <h3>{title}</h3>
        {status === null ? null : <span className="xs faint">{status.available ? `claude · ${status.model}` : "claude CLI not found"}</span>}
        <button type="button" className="eq-icon-btn" aria-label="Clear conversation" title="Clear conversation" onClick={clear} disabled={messages.length === 0}>
          ⌫
        </button>
        {onClose === undefined ? null : (
          <button type="button" className="eq-icon-btn" aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}>
            ×
          </button>
        )}
      </div>
      <div className="eq-chat" ref={scroller}>
        {top}
        {messages.length === 0 && sending === null ? <div className="small muted">{intro}</div> : null}
        {error === null ? null : <p className="eq-error">{error}</p>}
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="eq-msg user">
              {message.text}
              {message.attachments.length > 0 ? <div className="att">Attached: {message.attachments.join(", ")}</div> : null}
            </div>
          ) : (
            <div key={message.id} className="eq-msg assistant">
              {message.error === null ? <Markdown content={message.text} /> : <p className="eq-error">{message.error}</p>}
              <Changes
                message={message}
                onApply={(changes) => onApply(changes, message.id)}
                onDismiss={() => void rpc.call("chat_dismiss", { messageId: message.id }).then(refresh)}
              />
            </div>
          ),
        )}
        {sending === null ? null : (
          <>
            {messages.at(-1)?.text === sending ? null : <div className="eq-msg user">{sending}</div>}
            <div className="small muted" style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Spinner />
              Thinking. Web lookups and documents can take a minute.
            </div>
          </>
        )}
      </div>
      <div className="eq-compose">
        {messages.length === 0 || variant === "dock" ? (
          <div className="eq-suggest">
            {suggestions.map((suggestion) => (
              <button key={suggestion} type="button" onClick={() => void send(suggestion, [])}>
                {suggestion}
              </button>
            ))}
          </div>
        ) : null}
        {files.length === 0 ? null : (
          <div className="eq-files">
            {files.map((file) => (
              <span key={file.name}>
                {file.name}
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((item) => item !== file))}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        {sendError === null ? null : <p className="eq-error">{sendError}</p>}
        <textarea aria-label="Message the assistant" placeholder="Ask, or tell me what changed…" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKey} maxLength={LIMITS.message} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <button type="button" className="eq-btn gh sm" onClick={() => picker.current?.click()} disabled={files.length >= LIMITS.attachments}>
            Attach
          </button>
          <input ref={picker} type="file" hidden accept={ACCEPT} multiple onChange={(event) => setFiles([...files, ...Array.from(event.target.files ?? [])].slice(0, LIMITS.attachments))} />
          <button type="button" className="eq-btn pri sm" disabled={draft.trim() === "" || sending !== null} onClick={() => void send(draft, files)}>
            {sending === null ? "Send" : <Spinner />}
          </button>
        </div>
      </div>
    </aside>
  );
}
