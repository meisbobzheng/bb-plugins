import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRealtime } from "@get-bb/plugin-sdk/app";
import { NETWORK_CHANNEL } from "../../constants";
import type { NetworkState } from "../../contract";
import { BUILTIN_FLOWS } from "../../network/builtin/index";
import type { NetFlow } from "../../network/types";
import { errorText, useAtlasRpc } from "../useSnapshot";

export function useNetwork() {
  const rpc = useAtlasRpc();
  const [state, setState] = useState<NetworkState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const refetch = useCallback(() => {
    const request = ++latest.current;
    rpc.call("network", null).then(
      (next) => {
        if (request !== latest.current) return;
        setState(next);
        setError(null);
      },
      (cause: unknown) => {
        if (request === latest.current) setError(errorText(cause));
      },
    );
  }, [rpc]);

  useEffect(refetch, [refetch]);
  useRealtime(NETWORK_CHANNEL, refetch);

  const saved = state?.flows ?? [];
  const flows = useMemo(() => new Map<string, NetFlow>([...BUILTIN_FLOWS, ...saved].map((flow) => [flow.id, flow])), [saved]);
  return { state, saved, flows, error, refetch, rpc };
}
