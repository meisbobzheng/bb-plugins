import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRealtimeConnectionState, useRpc, type PluginRpcClient } from "@get-bb/plugin-sdk/app";
import type { Change } from "../changes";
import { CHANGED_CHANNEL, type ChangedKind } from "../channel";
import type { rpcContract } from "../contract";
import type { EquityData } from "../engine/model";
import type { ChatMessage } from "../store";

export type EquityRpc = PluginRpcClient<typeof rpcContract>;

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useEquityRpc(): EquityRpc {
  return useRpc<typeof rpcContract>();
}

function useChanged(kind: ChangedKind, handler: () => void): void {
  const latest = useRef(handler);
  latest.current = handler;
  useRealtime(CHANGED_CHANNEL, (payload: unknown) => {
    if (typeof payload === "object" && payload !== null && (payload as { kind?: unknown }).kind === kind) latest.current();
  });
  const connection = useRealtimeConnectionState();
  const previous = useRef(connection);
  useEffect(() => {
    if (connection === "connected" && previous.current === "reconnecting") latest.current();
    previous.current = connection;
  }, [connection]);
}

export interface EquityState {
  data: EquityData | null;
  loaded: boolean;
  error: string | null;
  save: (next: EquityData) => Promise<void>;
  apply: (changes: readonly Change[], messageId?: string) => Promise<void>;
  reset: (to: "empty" | "demo") => Promise<void>;
}

export function useEquityData(): EquityState {
  const rpc = useEquityRpc();
  const [data, setData] = useState<EquityData | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    rpc.call("data_get", null).then(
      (result) => {
        setData(result.data);
        setError(result.error);
        setLoaded(true);
      },
      (cause: unknown) => {
        setError(errorMessage(cause));
        setLoaded(true);
      },
    );
  }, [rpc]);
  useEffect(refresh, [refresh]);
  useChanged("data", refresh);
  const save = useCallback(
    async (next: EquityData) => {
      setData(next);
      setData((await rpc.call("data_save", { data: next })).data);
    },
    [rpc],
  );
  const apply = useCallback(async (changes: readonly Change[], messageId?: string) => setData((await rpc.call("data_apply", { changes: [...changes], ...(messageId === undefined ? {} : { messageId }) })).data), [rpc]);
  const reset = useCallback(async (to: "empty" | "demo") => setData((await rpc.call("data_reset", { to })).data), [rpc]);
  return { data, loaded, error, save, apply, reset };
}

export function useChat() {
  const rpc = useEquityRpc();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    rpc.call("chat_list", null).then(
      (result) => {
        setMessages(result.messages);
        setError(result.error);
      },
      (cause: unknown) => setError(errorMessage(cause)),
    );
  }, [rpc]);
  useEffect(refresh, [refresh]);
  useChanged("chat", refresh);
  return { messages, error, refresh, rpc };
}
