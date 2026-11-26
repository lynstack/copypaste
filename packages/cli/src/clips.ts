import { ApiError, type ClipApi } from "@copypaste/client/api";
import { type IdempotencyKey, sendUntilAnswered, type Resending } from "@copypaste/client/outbox";
import { type KeyLock, keyLockOf, type Sealing } from "@copypaste/client/sealing";
import { canDo, DENIED_CODE, type RefusableAction } from "@copypaste/core/access";
import type { SiteLimits } from "@copypaste/core/limits";
import { docOfStored, textOf } from "@copypaste/crdt/text-state";
import { deriveKey } from "@copypaste/crypto/cipher";
import { importLinkKey } from "@copypaste/crypto/link-key";
import type { ClipGetResponse, ClipPayload } from "@copypaste/protocol/api";
import type * as Y from "yjs";
import { CliError } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";
import { REFUSAL_WORDS, tryingAgain } from "./failure-words.ts";
import { passphrase } from "./passphrase.ts";

/**
 * What every command works with: the site's API, how clips are sealed, the process's io, and the
 * site's limits (`GET /api/settings`), asked when a command first needs them.
 */
export type Cli = {
  api: ClipApi;
  sealing: Sealing;
  io: CliIo;
  limits: () => Promise<SiteLimits>;
  /** The secret the command's link carries after the name (`#name.k1<secret>`); null: none. */
  linkSecret: string | null;
};

/**
 * How long a command sends a write again while the site doesn't answer: a person or a script
 * waits on it, so it gives up long before the page would, and says it failed offline.
 */
export const CLI_RESEND_FOR_MS = 2 * 60_000;

/**
 * How a command's writes go again (`sendUntilAnswered`): for `CLI_RESEND_FOR_MS`, saying why on
 * stderr each time one waits (`tryingAgain`), so a command never looks hung.
 */
export const cliResending = (io: CliIo): Resending => ({
  forMs: CLI_RESEND_FOR_MS,
  retrying: (waiting, cause) => {
    if (waiting) io.stderr(tryingAgain(cause));
  },
});

/**
 * Sends the write `send` makes until the site answers it for good, as `cliResending` says, telling
 * `retrying` too each time it waits to go again or goes.
 */
export function untilAnswered<T>(
  cli: Cli,
  send: (idempotencyKey: IdempotencyKey) => Promise<T>,
  { retrying }: Pick<Resending, "retrying"> = {},
): Promise<T> {
  const resending = cliResending(cli.io);
  return sendUntilAnswered(send, {
    ...resending,
    retrying: (waiting, cause) => {
      resending.retrying?.(waiting, cause);
      retrying?.(waiting, cause);
    },
  });
}

/** The site's limits as `api` tells them, asked once however often a run needs them. */
export function limitsOnce(api: Pick<ClipApi, "siteSettings">): () => Promise<SiteLimits> {
  let asked: Promise<SiteLimits> | null = null;
  return () => (asked ??= api.siteSettings().then(({ limits }) => limits));
}

/** A clip as a GET answers it: its whole payload, or sealed until revealed. */
export type LoadedClip = ClipGetResponse["clip"];

/** The clip `slug` names, as the server answers it now; null when the name holds none. */
export async function loadClip({ api }: Cli, slug: string): Promise<LoadedClip | null> {
  try {
    return (await api.get(slug)).clip;
  } catch (err) {
    if (err instanceof ApiError && err.clipGone) return null;
    throw err;
  }
}

/** Whether `clip` is a burn-after-read clip still sealed to this device. */
export const isSealed = (clip: LoadedClip): clip is Extract<LoadedClip, { sealed: true }> =>
  "sealed" in clip;

/**
 * Throws, as the site refuses it (`DENIED_CODE`), unless this device may `action` on `clip` as it
 * loaded (`canDo`): a sealed clip is a burn-after-read one this device didn't make, which `canDo`
 * lets do none of them, so a clip it lets pass is whole.
 */
export function assertMay(action: RefusableAction, clip: LoadedClip): asserts clip is ClipPayload {
  const may = isSealed(clip)
    ? canDo(action, { burnAfterRead: true }, false)
    : canDo(action, clip, clip.isOwner);
  if (may) return;
  const code = DENIED_CODE[action];
  throw new CliError("refused", REFUSAL_WORDS[code], code);
}

/**
 * The words that say revealing a burn-after-read clip deletes it, asked at the terminal and
 * named by the refusal a script meets without `--reveal`.
 */
const REVEAL_DELETES = "This clip burns after reading: showing it deletes it for everyone.";

/** The refusal of a command that shows part of a clip, met with one sealed: showing deletes it. */
export const sealedRefusal = () =>
  new CliError(
    "refused",
    `${REVEAL_DELETES} Run copypaste get --reveal to show its text and save its files at once.`,
    "sealed",
  );

/** A clip opened whole, with the key its content is sealed under (null: plain). */
export type OpenedClip = {
  clip: ClipPayload;
  key: CryptoKey | null;
  /** Whether opening it deleted it: a burn-after-read clip, which no one can open again. */
  burned: boolean;
};

/** How many times a reveal refused for a key changed since the clip was loaded is tried again. */
const MAX_REVEAL_TRIES = 3;

/**
 * The clip `slug` names, whole, with its key: a burn-after-read clip is revealed, which deletes
 * it, once the person says so at the terminal or the script passes `reveal`. An encrypted one's
 * passphrase, or the secret its link carries, is checked on its key check before
 * (`checkedSecret`), and the reveal burns it only under that key: one its creator changed since
 * is refused, deleting nothing, and loaded again, its key checked again, up to
 * `MAX_REVEAL_TRIES` times, as long as the name holds the clip the reveal was agreed for. Throws
 * when the name holds no clip, the reveal isn't agreed, the clip was made again under the name
 * meanwhile, the passphrase is missing or wrong, or the clip is under a link's key the link
 * carries none of (`OPENS_BY_LINK`) or another (`WRONG_LINK_KEY`).
 * `beforeReveal`, run on a sealed clip before anything is asked, throws to stop the reveal: what
 * the caller needs ready to keep what it returns.
 */
export async function openClip(
  cli: Cli,
  slug: string,
  reveal: boolean,
  beforeReveal: () => Promise<void> = async () => {},
): Promise<OpenedClip> {
  // The clip the reveal was agreed for: one made again under the name since isn't.
  let agreedFor: string | null = null;
  for (let tries = 1; ; tries++) {
    const clip = await loadClip(cli, slug);
    if (!clip) throw new CliError("notFound", REFUSAL_WORDS.notFound);
    if (!isSealed(clip)) return { clip, key: await keyFor(cli, clip), burned: false };
    if (agreedFor === null) {
      await agreeToReveal(cli, reveal, beforeReveal);
      agreedFor = clip.createdAt;
    } else if (agreedFor !== clip.createdAt) {
      throw new CliError("refused", REFUSAL_WORDS.replaced, "replaced");
    }
    const given = clip.encrypted ? await checkedSecret(cli, clip) : null;
    const ref = { slug, createdAt: clip.createdAt };
    const opened = await untilAnswered(cli, (idempotencyKey) =>
      cli.api.reveal(ref, { expectSalt: clip.salt }, { idempotencyKey }),
    ).catch((err: unknown) => {
      const keyChanged = err instanceof ApiError && err.code === "encryption";
      if (!keyChanged || tries === MAX_REVEAL_TRIES) throw err;
      return null;
    });
    if (opened) {
      // A clip whose burn-after-read was turned off answers unburned, under any key it has now.
      const lock = keyLockOf(opened.clip);
      const key = lock && (await keyOfLock(cli, lock, given ?? undefined));
      return { clip: opened.clip, key, burned: opened.burned };
    }
    cli.io.stderr("The clip's key changed since it was loaded. Loading it again.\n");
  }
}

/** Throws unless the reveal is agreed: `reveal`, or yes at the terminal, once `beforeReveal`. */
async function agreeToReveal(cli: Cli, reveal: boolean, beforeReveal: () => Promise<void>) {
  await beforeReveal();
  const agreed =
    reveal || (cli.io.interactive && (await cli.io.confirm(`${REVEAL_DELETES} Show it? [y/N] `)));
  if (agreed) return;
  throw new CliError(
    "confirm",
    cli.io.interactive ? "Not shown." : `${REVEAL_DELETES} Run again with --reveal to show it.`,
  );
}

/**
 * The passphrase of the sealed, encrypted clip `sealed`, or the secret its link carries, tried on
 * its key check: throws for a wrong one, revealing nothing. Returns the passphrase given; null
 * for a link's key.
 */
async function checkedSecret(
  cli: Cli,
  sealed: Extract<LoadedClip, { sealed: true; encrypted: true }>,
): Promise<string | null> {
  const lock = keyLockOf(sealed);
  const given = lock.kind === "passphrase" ? await passphrase(cli.io) : undefined;
  const key = await keyOfLock(cli, lock, given);
  if (!(await cli.sealing.opensKeyCheck(key, sealed.keyCheck))) throw wrongKey(lock);
  return given ?? null;
}

/** What the CLI says of a clip under a link's key that a link without its key names. */
const OPENS_BY_LINK = "This clip opens only with its full link.";

/**
 * Throws, asking nothing, unless the command's link carries the secret a clip under a link's key
 * opens with (`OPENS_BY_LINK`).
 */
export function assertLinkCarriesKey(cli: Cli): asserts cli is Cli & { linkSecret: string } {
  if (cli.linkSecret === null) throw new CliError("passphrase", OPENS_BY_LINK);
}

/** What the CLI says when the key a link carries doesn't open the clip. */
const WRONG_LINK_KEY = "This link's key doesn't open this clip.";

/** The refusal of a key that doesn't open the clip under `lock`, worded for how it was made. */
const wrongKey = (lock: KeyLock | null) =>
  new CliError("passphrase", lock?.kind === "link" ? WRONG_LINK_KEY : "Wrong passphrase.");

/**
 * The key `lock` names, made again: from the secret the command's link carries for a link's key
 * (throws, asking nothing, when it carries none), else from `given`, or the passphrase had then.
 */
async function keyOfLock(cli: Cli, lock: KeyLock, given?: string): Promise<CryptoKey> {
  if (lock.kind === "passphrase") {
    return deriveKey(given ?? (await passphrase(cli.io)), lock.salt, lock.kdfIterations);
  }
  assertLinkCarriesKey(cli);
  return importLinkKey(cli.linkSecret, lock.salt);
}

/**
 * The key `clip`'s content is sealed under, from its passphrase or the secret the command's link
 * carries; null for a plain clip. The key isn't checked here: `readClip` finds a wrong one when the
 * content won't open. Throws, asking nothing, for a clip under a link's key the link carries none
 * of.
 */
export async function keyFor(
  cli: Cli,
  clip: Pick<ClipPayload, "encrypted" | "salt" | "keyKind" | "kdfIterations">,
): Promise<CryptoKey | null> {
  const lock = keyLockOf(clip);
  return lock && keyOfLock(cli, lock);
}

/**
 * `clip`'s text and the doc it is, read under `key` as the page reads it, so an edit made on the
 * doc merges with the other devices'. Throws when the content won't open: a wrong passphrase, or a
 * link's key that isn't the clip's.
 */
export async function readClip(
  { sealing }: Cli,
  clip: ClipPayload,
  key: CryptoKey | null,
): Promise<{ text: string; doc: Y.Doc }> {
  let opened;
  try {
    opened = await sealing.openText(clip, key);
  } catch {
    throw wrongKey(keyLockOf(clip));
  }
  const doc = docOfStored(opened);
  return { text: textOf(doc).toString(), doc };
}
