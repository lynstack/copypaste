import { type ClipApiDeps, createClipApi } from "@copypaste/client/api";
import {
  createClipKeys,
  createEntryKeys,
  createSealing,
  createLinkKeys,
  type HeldKey,
  keyedClipRequester,
  sealLimitsOf,
} from "@copypaste/client/sealing";
import * as CORE_LIMITS from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import * as clipKeyCipher from "@copypaste/crypto/clip-keys";
import * as entryKeyCipher from "@copypaste/crypto/entry-keys";
import { newLinkSecret } from "@copypaste/crypto/link-key";
import type { LiveSyncSettings } from "@copypaste/protocol/api";
import type { CliIo } from "./cli-io.ts";
import { limitsOnce, type Cli } from "./clips.ts";
import { fileOwnerTokens } from "./owner-token-file.ts";
import { configFolder } from "./settings.ts";
import { fileSitePass } from "./site-pass-file.ts";
import { liveSyncUnavailable } from "./watch.ts";

/**
 * The CLI on the API `deps` reach, with the real cipher: no key held yet (`Cli.heldKeys`, whose
 * proofs the API sends), and no link's secret (`Cli.linkSecret`).
 */
export function cliOn(deps: Pick<ClipApiDeps, "url" | "ownerTokens" | "sitePass">, io: CliIo): Cli {
  const heldKeys = new Map<string, HeldKey>();
  const proofsOf = (slug: string) => {
    const held = heldKeys.get(slug);
    return held === undefined ? [] : [held.proof];
  };
  const api = createClipApi({ ...deps, keyProofs: { get: proofsOf } });
  const limits = limitsOnce(api);
  const sealing = createSealing(cipher, async () => sealLimitsOf(CORE_LIMITS, await limits()));
  const keyCipher = { ...clipKeyCipher, ...entryKeyCipher, newLinkSecret };
  const clipKeys = createClipKeys(keyCipher);
  const linkKeys = createLinkKeys(keyCipher);
  const entryKeys = createEntryKeys(entryKeyCipher);
  const newClipRequest = keyedClipRequester(clipKeys, sealing.sealText);
  const { ownerTokens } = deps;
  return {
    api,
    ownerTokens,
    sealing,
    clipKeys,
    linkKeys,
    entryKeys,
    newClipRequest,
    heldKeys,
    io,
    limits,
    linkSecret: null,
  };
}

/** The CLI on `server`: its API, and the owner tokens and the site's pass kept in the config. */
export function connectCli(server: string, io: CliIo): Cli {
  const folder = configFolder(io.env);
  return cliOn(
    {
      url: (path) => `${server}${path}`,
      ownerTokens: fileOwnerTokens(folder, server),
      sitePass: fileSitePass(folder, server, io),
    },
    io,
  );
}

/**
 * The live sync the site sets up (`api.liveSync`); null when it has none, or doesn't say, and the
 * watch then polls: quietly for none, and said on stderr for a failure (a refusal, none came
 * within the API's timeout, a response this CLI can't read).
 */
export async function liveSyncOf(cli: Cli): Promise<LiveSyncSettings | null> {
  try {
    return (await cli.api.liveSync()).liveSync;
  } catch (err) {
    cli.io.stderr(liveSyncUnavailable(err));
    return null;
  }
}
