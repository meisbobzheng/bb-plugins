import type { z } from "zod";
import type { EquityData } from "./engine/model";
import { dataSchema } from "./schema";
import type { chatMessageSchema } from "./contract";
import { isSealed, open, seal, VaultError, type KeySource } from "./vault";

export type ChatMessage = z.infer<typeof chatMessageSchema>;

export interface Kv {
  get<T>(key: string): Promise<T | null | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<unknown>;
}

const DATA_KEY = "data";
const CHAT_KEY = "chat";
export const CHAT_LIMIT = 60;

export interface Store {
  data(): Promise<EquityData | null>;
  saveData(data: EquityData): Promise<EquityData>;
  chat(): Promise<ChatMessage[]>;
  saveChat(messages: ChatMessage[]): Promise<void>;
  clearChat(): Promise<void>;
}

export function createStore(kv: Kv, keys: KeySource): Store {
  async function read<T>(name: string): Promise<T | null> {
    const stored = await kv.get<unknown>(name);
    if (stored === null || stored === undefined) return null;
    if (!isSealed(stored)) throw new VaultError(`Stored ${name} is not in the encrypted format.`);
    return open<T>(await keys.key(), stored);
  }
  async function write(name: string, value: unknown): Promise<void> {
    await kv.set(name, seal(await keys.key(), value));
  }
  return {
    async data() {
      const raw = await read<unknown>(DATA_KEY);
      if (raw === null) return null;
      const parsed = dataSchema.safeParse(raw);
      if (!parsed.success) throw new VaultError(`Stored equity data is invalid: ${parsed.error.issues[0]?.message ?? "unknown problem"}`);
      return parsed.data;
    },
    async saveData(data) {
      const parsed = dataSchema.parse(data);
      await write(DATA_KEY, parsed);
      return parsed;
    },
    async chat() {
      return (await read<ChatMessage[]>(CHAT_KEY)) ?? [];
    },
    async saveChat(messages) {
      await write(CHAT_KEY, messages.slice(-CHAT_LIMIT));
    },
    async clearChat() {
      await kv.delete(CHAT_KEY);
    },
  };
}
