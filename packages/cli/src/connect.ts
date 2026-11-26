import { createClipApi } from "@copypaste/client/api";
import { createSealing } from "@copypaste/client/sealing";
import * as cipher from "@copypaste/crypto/cipher";
import { importLinkKey } from "@copypaste/crypto/link-key";
import type { LiveSyncSettings } from "@copypaste/protocol/api";
import type { CliIo } from "./cli-io.ts";
import { limitsOnce, type Cli } from "./clips.ts";
import { fileOwnerTokens } from "./owner-token-file.ts";
import { configFolder } from "./settings.ts";
import { fileSitePass } from "./site-pass-file.ts";
import { liveSyncUnavailable } from "./watch.ts";

/**
 * The CLI on `server`: its API, the owner tokens and the site's pass kept in the config folder,
 * the real cipher; no link's secret yet (`Cli.linkSecret`).
 */
export function connectCli(server: string, io: CliIo): Cli {
  const folder = configFolder(io.env);
  const api = createClipApi({
    url: (path) => `${server}${path}`,
    ownerTokens: fileOwnerTokens(folder, server),
    sitePass: fileSitePass(folder, server, io),
  });
  const sealing = createSealing({ ...cipher, importLinkKey });
  return { api, sealing, io, limits: limitsOnce(api), linkSecret: null };
}

/**
 * The live sync the site sets up (`api.liveSync`); null when it has none, or doesn't say, and the
 * watch then polls: quietly for none, and said on stderr for a failure (a refusal, none came
 * within the API's timeout, an answer this CLI can't read).
 */
export async function liveSyncOf(cli: Cli): Promise<LiveSyncSettings | null> {
  try {
    return (await cli.api.liveSync()).liveSync;
  } catch (err) {
    cli.io.stderr(liveSyncUnavailable(err));
    return null;
  }
}
