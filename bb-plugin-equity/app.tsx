import { definePluginApp, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { useCallback, useEffect, useState } from "react";
import { CHANGED_CHANNEL } from "./channel";
import type { rpcContract } from "./contract";
import { today } from "./engine/dates";
import { alerts } from "./engine/timeline";
import { EquityPage } from "./ui/Page";

function useAlertBadge() {
  const rpc = useRpc<typeof rpcContract>();
  const [total, setTotal] = useState(0);
  const refresh = useCallback(() => {
    rpc.call("data_get", null).then(
      ({ data }) => setTotal(data === null ? 0 : alerts(data, today()).length),
      () => setTotal(0),
    );
  }, [rpc]);
  useEffect(refresh, [refresh]);
  useRealtime(CHANGED_CHANNEL, refresh);
  return total === 0 ? null : { count: total, tone: "warning" as const, label: `${total} equity deadline${total === 1 ? "" : "s"} coming up` };
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "equity",
    title: "Equity",
    icon: "equity/chart",
    path: "equity",
    component: EquityPage,
    experimental_useBadge: useAlertBadge,
  });
});
