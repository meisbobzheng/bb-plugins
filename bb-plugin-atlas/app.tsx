import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { AtlasPage } from "./components/AtlasPage";
import { NetworkPage } from "./components/network/NetworkPage";
import { NETWORK_PATH, PANEL_PATH } from "./constants";

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "atlas",
    title: "Atlas",
    icon: "Layers",
    path: PANEL_PATH,
    component: AtlasPage,
  });
  app.slots.navPanel({
    id: "network",
    title: "3GPP Network",
    icon: "Network",
    path: NETWORK_PATH,
    component: NetworkPage,
  });
});
