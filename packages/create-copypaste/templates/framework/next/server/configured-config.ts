import "server-only";
import { serverDeps } from "@lynstack/copypaste/config/drivers";
import type { AppConfig } from "@lynstack/copypaste/host/config";
import config from "@/copypaste.config";
import { configuredShell } from "./configured-shell";
import { drivers } from "./drivers";

const {
  db,
  storage,
  liveSync,
  cronSecret,
  siteLimits,
  databaseSizeLimitBytes,
  fileStorageLimitBytes,
  addressBudgets,
} = serverDeps(config, drivers);

/** The whole config as this app's settings give it: the shell's, and the API's. */
export const configuredConfig: AppConfig = {
  ...configuredShell,
  api: {
    db,
    storage,
    liveSync,
    cronSecret,
    siteLimits,
    databaseSizeLimitBytes,
    fileStorageLimitBytes,
    addressBudgets,
  },
};
