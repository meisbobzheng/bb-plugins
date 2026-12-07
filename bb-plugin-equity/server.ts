import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { registerAgentTools } from "./agent";
import { createAssistant } from "./assistant";
import { applyChanges, ChangeError } from "./changes";
import { CHANGED_CHANNEL, type ChangedKind } from "./channel";
import { rpcContract } from "./contract";
import { today } from "./engine/dates";
import { demoData, emptyData } from "./engine/model";
import { createStore, type ChatMessage } from "./store";
import { keychainKey, VaultError } from "./vault";

export { rpcContract };

const FALLBACK_BIN_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", path.join(homedir(), ".local", "bin"), path.join(homedir(), ".claude", "local")];

const executable = (candidate: string) => access(candidate, constants.X_OK).then(() => candidate, () => null);

export async function resolveCommand(command: string): Promise<string | null> {
  if (command.includes(path.sep)) return executable(command);
  for (const directory of [...(process.env.PATH ?? "").split(path.delimiter).filter((entry) => entry !== ""), ...FALLBACK_BIN_DIRS]) {
    const found = await executable(path.join(directory, command));
    if (found !== null) return found;
  }
  return null;
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const newId = (prefix: string) => `${prefix}-${Array.from(randomBytes(6), (byte) => ALPHABET[byte % ALPHABET.length]).join("")}`;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    model: { type: "string", label: "Model for the assistant (claude --model)", default: "sonnet" },
    claudePath: { type: "string", label: "claude CLI path", default: "claude" },
    timeoutSeconds: { type: "number", label: "Assistant timeout (seconds)", default: 240, experimental_schema: z.number().int().min(30).max(900) },
  });
  const current = await settings.get();

  const store = createStore(bb.storage.kv, keychainKey());
  const publish = (kind: ChangedKind) => bb.realtime.publish(CHANGED_CHANNEL, { kind });
  const claudePath = async () => (await resolveCommand(current.claudePath)) ?? current.claudePath;
  const assistant = createAssistant({ claudePath, model: async () => current.model, timeoutMs: current.timeoutSeconds * 1000 });

  const saveData = async (data: Parameters<typeof store.saveData>[0]) => {
    const saved = await store.saveData(data);
    publish("data");
    return saved;
  };
  const updateMessage = async (id: string, patch: Partial<ChatMessage>) => {
    const messages = await store.chat();
    await store.saveChat(messages.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
    publish("chat");
  };

  bb.rpc.register(rpcContract, {
    data_get: async () => {
      try {
        return { data: await store.data(), error: null };
      } catch (error) {
        if (error instanceof VaultError) return { data: null, error: error.message };
        throw error;
      }
    },
    data_save: async ({ data }) => ({ data: await saveData(data) }),
    data_apply: async ({ changes, messageId }) => {
      try {
        const data = await saveData(applyChanges((await store.data()) ?? emptyData(), changes, newId));
        if (messageId !== undefined) await updateMessage(messageId, { status: "applied" });
        return { data };
      } catch (error) {
        if (error instanceof ChangeError || error instanceof z.ZodError) throw new Error(`Could not apply the changes: ${message(error)}`);
        throw error;
      }
    },
    data_reset: async ({ to }) => ({ data: await saveData(to === "demo" ? demoData() : emptyData()) }),
    chat_list: async () => {
      try {
        return { messages: await store.chat(), error: null };
      } catch (error) {
        return { messages: [], error: message(error) };
      }
    },
    chat_send: async ({ message: text, attachments, context }) => {
      const history = await store.chat();
      const at = new Date().toISOString();
      const question: ChatMessage = { id: newId("msg"), role: "user", text, at, attachments: attachments.map((file) => file.name), changes: [], status: "none", error: null };
      await store.saveChat([...history, question]);
      publish("chat");
      let reply: ChatMessage;
      try {
        const answer = await assistant.ask({ data: await store.data(), on: today(), context, history, message: text, attachments });
        reply = { id: newId("msg"), role: "assistant", text: answer.reply, at: new Date().toISOString(), attachments: [], changes: answer.changes, status: answer.changes.length > 0 ? "pending" : "none", error: null };
      } catch (error) {
        reply = { id: newId("msg"), role: "assistant", text: "", at: new Date().toISOString(), attachments: [], changes: [], status: "none", error: message(error) };
      }
      await store.saveChat([...(await store.chat()), reply]);
      publish("chat");
      return { reply };
    },
    import_extract: async ({ files }) => ({ extraction: await assistant.extract({ data: await store.data(), on: today(), attachments: files }) }),
    chat_dismiss: async ({ messageId }) => {
      await updateMessage(messageId, { status: "dismissed" });
      return { ok: true };
    },
    chat_clear: async () => {
      await store.clearChat();
      publish("chat");
      return { ok: true };
    },
    status: async () => {
      const resolved = await resolveCommand(current.claudePath);
      return { claude: { available: resolved !== null, path: resolved ?? current.claudePath, model: current.model } };
    },
  });

  registerAgentTools(bb, () => store.data(), today);
}
