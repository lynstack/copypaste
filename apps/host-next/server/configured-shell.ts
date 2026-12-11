import "server-only";
import type { ShellConfig } from "@lynstack/copypaste/host/config";
import config from "@/copypaste.config";
import { configuredSite } from "./configured-site";
import { log } from "./logger";

/**
 * The shell's config as this app's settings give it: the site's, its log, where its files'
 * links point and its password. Apart from the site's, so the pages load none of it. It reads no
 * driver and no secret of the store's, so a server of the pages alone runs without either.
 */
export const configuredShell: ShellConfig = {
  ...configuredSite,
  log,
  fileOrigins: config.fileOrigins,
  password: config.password,
};
