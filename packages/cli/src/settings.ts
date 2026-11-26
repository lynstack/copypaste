import path from "node:path";
import { CliError } from "./cli-error.ts";
import { readConfig } from "./config-file.ts";

/** The site a bare clip name is on when no option names one: `COPYPASTE_URL`, else the config's. */
const defaultSite = (env: CliEnv) => env.COPYPASTE_URL || readConfig(configFolder(env)).server;

/**
 * The CopyPaste site to talk to, without a trailing slash: `option` (`--server`, or a link's),
 * else `COPYPASTE_URL`, else the site `copypaste config set server` keeps. There is no built-in
 * default: each site, self-hosted or not, is named. Throws for none, or one that isn't an http(s)
 * URL.
 */
export function serverUrl(option: string | undefined, env: CliEnv): string {
  const given = option ?? defaultSite(env);
  if (!given) {
    throw new CliError(
      "usage",
      "Name the site: --server <url>, COPYPASTE_URL, or copypaste config set server <url>.",
    );
  }
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new CliError("usage", `Not a URL: ${given}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new CliError("usage", `The site's URL must start with https:// or http://: ${given}`);
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** Where the CLI keeps what it remembers: `$XDG_CONFIG_HOME/copypaste`, else `~/.config/…`. */
export function configFolder(env: CliEnv): string {
  const base = env.XDG_CONFIG_HOME || path.join(env.HOME ?? ".", ".config");
  return path.join(base, "copypaste");
}

type CliEnv = Readonly<Record<string, string | undefined>>;
