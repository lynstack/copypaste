import { readFileSync } from "node:fs";
import path from "node:path";
import type { SitePass } from "@copypaste/client/api";
import { CliError } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";
import { hashedName, writePrivateFile } from "./private-file.ts";
import { serverUrl } from "./settings.ts";

/** The environment variable a script gives a locked site's password in, as no option takes it. */
export const SITE_PASSWORD_ENV = "COPYPASTE_SITE_PASSWORD";

/** The folder in the CLI's config folder that holds one pass per locked site. */
export const SITE_PASSES_FOLDER = "site-passes";

/** What the CLI says when `server`'s password is needed and none can be had. */
export const sitePasswordNeeded = (server: string) =>
  `${server} is locked by a password. Make it the default site (COPYPASTE_URL, or copypaste ` +
  `config set server) and set ${SITE_PASSWORD_ENV} to its password.`;

/**
 * Whether `env`'s `SITE_PASSWORD_ENV` is `server`'s: the default site alone (`serverUrl` with no
 * option: `COPYPASTE_URL`, else the config's), never one a link or `--server` names.
 */
function isEnvPasswordFor(server: string, env: CliIo["env"]): boolean {
  try {
    return serverUrl(undefined, env) === server;
  } catch {
    return false;
  }
}

/**
 * The pass through `server`'s password, kept in `folder`'s `SITE_PASSES_FOLDER` (0600, in 0700
 * folders), never the password itself. Renewed with `COPYPASTE_SITE_PASSWORD` when `server` is
 * the default site (`isEnvPasswordFor`; a link may name any other, which must never get it), else
 * the password asked at the terminal without echo, naming the site; throws `siteLocked` when there
 * is neither. A pass that can't be read or written is asked for again on the next run.
 */
export function fileSitePass(folder: string, server: string, io: CliIo): SitePass {
  const passesAt = path.join(folder, SITE_PASSES_FOLDER);
  const file = path.join(passesAt, hashedName(server));

  async function password(): Promise<string> {
    const given = io.env[SITE_PASSWORD_ENV];
    if (given && isEnvPasswordFor(server, io.env)) return given;
    if (!io.interactive) throw new CliError("refused", sitePasswordNeeded(server), "siteLocked");
    const typed = await io.askSecret(`Password of ${server}: `);
    if (!typed) throw new CliError("refused", "No site password given.", "siteLocked");
    return typed;
  }

  let kept: string | null = null;
  return {
    held() {
      if (kept !== null) return kept;
      try {
        return readFileSync(file, "utf8") || null;
      } catch {
        return null;
      }
    },
    async renew(unlock) {
      const pass = await unlock(await password());
      if (pass !== null) {
        kept = pass;
        // Storage unavailable: the pass still serves this run.
        writePrivateFile(file, pass);
      }
      return pass;
    },
  };
}
