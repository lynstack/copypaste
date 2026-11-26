import "server-only";
import type { ShellConfig } from "@lynstack/copypaste/host/config";
import config from "@/copypaste.config";
import { configuredSite } from "./configured-site";
import { drivers } from "./drivers";
import { log } from "./logger";

/**
 * The shell's config as this app's settings give it: the site's, its log, its store and its
 * password. Apart from the site's, so the pages load none of it.
 */
export const configuredShell: ShellConfig = {
  ...configuredSite,
  log,
  storage: drivers.storage,
  password: config.password,
};
