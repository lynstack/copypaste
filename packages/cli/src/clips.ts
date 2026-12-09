import { ApiError, type ClipApi, type OwnerTokens } from "@copypaste/client/api";
import { type IdempotencyKey, sendUntilAnswered, type Resending } from "@copypaste/client/outbox";
import {
  type ClipKeyLock,
  clipKeyLockOf,
  type ClipKeys,
  type HeldKey,
  type KeyedClipInputs,
  type NewKeyedClip,
  type OpenedKey,
  type SealKey,
  type Sealing,
  type EntryKeys,
  type LinkKeys,
  type SlotOpener,
} from "@copypaste/client/sealing";
import { canDo, deniedCode, type RefusableAction } from "@copypaste/core/access";
import type { SiteLimits } from "@copypaste/core/limits";
import { docOfStored, textOf } from "@copypaste/crdt/text-state";
import type { ClipGetResponse, ClipLocked, ClipPayload } from "@copypaste/protocol/api";
import type * as Y from "yjs";
import { CliError } from "./cli-error.ts";
import type { CliIo } from "./cli-io.ts";
import { REFUSAL_WORDS, tryingAgain, UNREADABLE } from "./failure-words.ts";
import { passphrase } from "./passphrase.ts";

/**
 * What every command works with: the site's API, how clips are sealed and keyed, the process's io,
 * and the site's limits (`GET /api/settings`), asked when a command first needs them.
 */
export type Cli = {
  api: ClipApi;
  /** The owner tokens `api` sends: one held for a name may be its clip's creator's. */
  ownerTokens: Pick<OwnerTokens, "get">;
  sealing: Sealing;
  /** How a clip's key, its slots and its files' keys are made and opened. */
  clipKeys: ClipKeys;
  /** How a read-only or write-only link is named to the API, and a read-only one read by. */
  linkKeys: LinkKeys;
  /** How what a write-only link sends is sealed for its clip. */
  entryKeys: EntryKeys;
  /** A new clip's create, under a new clip key when encrypted (`keyedClipRequester`). */
  newClipRequest: (inputs: KeyedClipInputs) => Promise<NewKeyedClip>;
  /**
   * The key each clip this run opened or made is under, by the clip's name, whose write proof
   * `api` sends with every request about it (`holdKey`). In memory alone, never stored.
   */
  heldKeys: Map<string, HeldKey>;
  io: CliIo;
  limits: () => Promise<SiteLimits>;
  /** The secret the command's link carries after the name (`#name.k1<secret>`); null: none. */
  linkSecret: string | null;
};

/**
 * How long a command retries a write while the site gives no response or a transient error: a
 * person or a script waits on it, so it gives up long before the page would, and says it failed
 * offline.
 */
export const CLI_RESEND_FOR_MS = 2 * 60_000;

/**
 * How a command retries its writes (`sendUntilAnswered`): for `CLI_RESEND_FOR_MS`, saying why on
 * stderr each time one waits (`tryingAgain`), so a command never looks hung.
 */
export const cliResending = (io: CliIo): Resending => ({
  forMs: CLI_RESEND_FOR_MS,
  retrying: (waiting, cause) => {
    if (waiting) io.stderr(tryingAgain(cause));
  },
});

/**
 * Sends the write `send` makes until the site returns a final response, retrying as
 * `cliResending` says, and tells `retrying` too each time it waits to retry or retries.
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

/** A clip as a GET returns it: its whole payload, sealed until revealed, or locked. */
export type AnsweredClip = ClipGetResponse["clip"];

/** A clip as this device loads it, its key opened: whole, or sealed until revealed. */
export type LoadedClip = Exclude<AnsweredClip, ClipLocked>;

/**
 * The clip `slug` names, as the server returns it now, locked to this device perhaps
 * (`isLocked`); null when the name holds none.
 */
export async function loadAnswer({ api }: Cli, slug: string): Promise<AnsweredClip | null> {
  try {
    return (await api.get(slug)).clip;
  } catch (err) {
    if (err instanceof ApiError && err.clipGone) return null;
    throw err;
  }
}

/**
 * Whether `clip` is the locked form of an encrypted clip (`ClipLocked`), which the site returns
 * to a device proving none of its key (`heldKeys`): its slots, no ciphertext, and not whether it
 * burns after reading.
 */
export const isLocked = (clip: AnsweredClip): clip is ClipLocked => "locked" in clip;

/** How many times a clip found locked under a key changed since it was opened is opened again. */
export const MAX_LOCKED_LOADS = 3;

/**
 * The clip `slug` names, as the server returns it to this device, its key opened when it comes
 * locked (`unlockedClip`). Null when the name holds none.
 */
export async function loadClip(
  cli: Cli,
  slug: string,
  ask: () => Promise<string> = () => passphrase(cli.io),
): Promise<LoadedClip | null> {
  return unlockedClip(cli, slug, await loadAnswer(cli, slug), ask);
}

/**
 * `answered`, the clip `slug` names as the server just returned it, unless it is locked
 * (`isLocked`): then its key is opened (`openLock`, by the link's secret or the passphrase `ask`
 * gives, asked once) and the clip loaded again proving it, whole or sealed for its reveal. Null
 * when the name holds none. Throws as `openLock` does, and as needing its key (`keyRequired`)
 * once its key changed again as each of `MAX_LOCKED_LOADS` keys opened.
 */
export async function unlockedClip(
  cli: Cli,
  slug: string,
  answered: AnsweredClip | null,
  ask: () => Promise<string> = () => passphrase(cli.io),
): Promise<LoadedClip | null> {
  let given: Promise<string> | null = null;
  const askOnce = () => (given ??= ask());
  let clip = answered;
  for (let opened = 0; clip && isLocked(clip); opened++) {
    const lock = { keyId: clip.keyId, slots: clip.keySlots };
    if (opened >= MAX_LOCKED_LOADS) {
      throw new CliError("refused", REFUSAL_WORDS.keyRequired, "keyRequired");
    }
    await openLock(cli, slug, lock, askOnce);
    clip = await loadAnswer(cli, slug);
  }
  return clip;
}

/** Whether the site returned `clip` sealed: a burn-after-read clip sealed to this device. */
export const isSealed = (clip: LoadedClip): clip is Extract<LoadedClip, { sealed: true }> =>
  "sealed" in clip;

/** What `canDo` weighs of `clip` as it loaded, and of this device as its creator or not. */
function kindOf(clip: LoadedClip) {
  return isSealed(clip)
    ? { kind: { burnAfterRead: true, encrypted: clip.encrypted }, owner: false }
    : {
        kind: { burnAfterRead: clip.burnAfterRead, encrypted: clip.encrypted },
        owner: clip.isOwner,
      };
}

/**
 * Throws, as the site refuses it (`deniedCode`), unless this device may `action` on `clip` as it
 * loaded (`canDo`), proving the key of an encrypted clip: the CLI opens one's key, which
 * records its proof (`holdKey`), before it acts on it, or fails. A sealed clip is a
 * burn-after-read one this device didn't make, which `canDo` lets do none of them, so a clip it
 * lets pass is whole.
 */
export function assertMay(action: RefusableAction, clip: LoadedClip): asserts clip is ClipPayload {
  const { kind, owner } = kindOf(clip);
  const requester = { owner, provesKey: true };
  if (canDo(action, kind, requester)) return;
  const code = deniedCode(action, kind, requester);
  throw new CliError("refused", REFUSAL_WORDS[code], code);
}

/**
 * Whether this device may `action` on `clip` without proving its key (`canDo`): true for an
 * unencrypted clip, and for a few of its creator's actions on an encrypted one; false otherwise,
 * the key then opened first (`openKeyFor`).
 */
export function mayWithoutKey(action: RefusableAction, clip: LoadedClip): boolean {
  const { kind, owner } = kindOf(clip);
  return canDo(action, kind, { owner, provesKey: false });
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

/** A clip opened whole, with the key its content is sealed under (null: unencrypted). */
export type OpenedClip = {
  clip: ClipPayload;
  key: HeldKey | null;
  /** Whether opening it deleted it: a burn-after-read clip, which no one can open again. */
  burned: boolean;
};

/** How many times a reveal refused for a key changed since the clip was loaded is tried again. */
const MAX_REVEAL_TRIES = 3;

/** Whether a reveal was refused for the key it proved or expected: changed since the load. */
const refusedForItsKey = (err: unknown) =>
  err instanceof ApiError && (err.code === "encryption" || err.code === "keyRequired");

/**
 * The clip `slug` names, whole, with its key: a burn-after-read clip is revealed, which deletes
 * it, once the person says so at the terminal or the script passes `reveal`. An encrypted one's
 * slot is opened before (`openLock`), its proof sent with the reveal, which burns it only under
 * that key: one its creator changed since is refused, deleting nothing, and loaded again, its slot
 * opened again with the passphrase given first, up to `MAX_REVEAL_TRIES` times, as long as the
 * name holds the clip the reveal was agreed for. Throws when the name holds no clip, the reveal
 * isn't agreed, the clip was made again under the name meanwhile, its key opens by neither the
 * passphrase nor the link's secret (`openLock`), or it is encrypted in a form the CLI can't read.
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
  // Asked once, however many times the clip's key changes.
  let given: Promise<string> | null = null;
  const askOnce = () => (given ??= passphrase(cli.io));
  for (let tries = 1; ; tries++) {
    const clip = await loadClip(cli, slug, askOnce);
    if (!clip) throw new CliError("notFound", REFUSAL_WORDS.notFound);
    // Loaded proving its key, when it has one (`loadClip`): held, it is asked for no more.
    if (!isSealed(clip)) return { clip, key: await openKeyFor(cli, clip), burned: false };
    if (agreedFor === null) {
      await agreeToReveal(cli, reveal, beforeReveal);
      agreedFor = clip.createdAt;
    } else if (agreedFor !== clip.createdAt) {
      throw new CliError("refused", REFUSAL_WORDS.replaced, "replaced");
    }
    const held = await openKeyFor(cli, clip);
    const ref = { slug, createdAt: clip.createdAt };
    const opened = await untilAnswered(cli, (idempotencyKey) =>
      cli.api.reveal(ref, { expectKeyId: clip.keyId }, { idempotencyKey }),
    ).catch((err: unknown) => {
      if (!refusedForItsKey(err) || tries === MAX_REVEAL_TRIES) throw err;
      return null;
    });
    if (opened) {
      // Proved, the key is the clip's still; one whose burn-after-read was turned off may be
      // unencrypted.
      const key = held?.keyId === opened.clip.keyId ? held : await openKeyFor(cli, opened.clip);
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

/** What the CLI says of a clip with no passphrase's slot, at a link without a secret. */
const OPENS_BY_LINK = "This clip opens only with its full link.";

/** What the CLI says when the secret a link carries opens none of the clip's slots. */
const WRONG_LINK_KEY = "This link's key doesn't open this clip.";

/**
 * The key a clip's text and files open under, and how it was opened, which a refusal of what
 * won't open is worded for (`wrongKey`): a clip key held, or the content key a read-only link
 * reads.
 */
export type ContentKey = SealKey & { opener: Pick<SlotOpener, "kind"> };

/**
 * The refusal of a key that doesn't open the clip, worded for what was tried: a link's secret, or
 * a passphrase (the words too when nothing says which).
 */
export const wrongKey = (tried: SlotOpener["kind"] | undefined) =>
  new CliError("passphrase", tried === "link" ? WRONG_LINK_KEY : "Wrong passphrase.");

/** How the CLI opens a clip's key: by a link's secret, or by a passphrase. */
type Opening = { kind: "link"; secret: string } | { kind: "passphrase" };

/**
 * How the CLI opens the key `lock` names: by the secret the command's link carries, through a
 * link's slot, when it carries one; else by a passphrase, through its passphrase's slot. Throws,
 * asking nothing, for a clip with no passphrase's slot at a link without a secret
 * (`OPENS_BY_LINK`).
 */
function openingOf(cli: Cli, lock: Pick<ClipKeyLock, "slots">): Opening {
  if (cli.linkSecret !== null) return { kind: "link", secret: cli.linkSecret };
  if (lock.slots.some((slot) => slot.kind === "passphrase")) return { kind: "passphrase" };
  throw new CliError("passphrase", OPENS_BY_LINK);
}

/**
 * Keeps `held`'s write proof for the clip `slug` names, which every later request about it then
 * sends, and returns `held`.
 */
export function holdKey(cli: Cli, slug: string, held: HeldKey): HeldKey {
  cli.heldKeys.set(slug, held);
  return held;
}

/**
 * The key of the clip `slug` names that `lock` locks, opened through one of its slots as
 * `openingOf` says: with the link's secret, or the passphrase `ask` gives (`passphrase` by
 * default). Holds it (`holdKey`). Throws when what was tried opens no slot (`wrongKey`), and as
 * `openingOf` does.
 */
async function openLock(
  cli: Cli,
  slug: string,
  lock: ClipKeyLock,
  ask: () => Promise<string> = () => passphrase(cli.io),
): Promise<HeldKey> {
  const { clipKeys } = cli;
  const { keyId, slots } = lock;
  const opening = openingOf(cli, lock);
  const opened: OpenedKey | null =
    opening.kind === "link"
      ? await clipKeys.openWithLinkSecret(slug, keyId, slots, opening.secret)
      : await clipKeys.openWithPassphrase(slug, keyId, slots, await ask());
  if (!opened) throw wrongKey(opening.kind);
  return holdKey(cli, slug, { ...opened.key, opener: opened.opener, slots });
}

/**
 * The key `clip`'s content is sealed under: the one held for it (`heldKeys`), else opened through
 * one of its slots (`openLock`) and held (`holdKey`); null for an unencrypted clip. Throws, asking
 * nothing, for one whose response names no key (`UNREADABLE`) and for one with no passphrase's
 * slot at a link without a secret; throws for a passphrase or a link's secret that opens none of
 * its slots.
 */
export async function openKeyFor(
  cli: Cli,
  clip: Parameters<typeof clipKeyLockOf>[0] & { slug: string },
): Promise<HeldKey | null> {
  if (!clip.encrypted) return null;
  const lock = clipKeyLockOf(clip);
  if (!lock) throw new CliError("failed", UNREADABLE, "unreadable");
  const held = cli.heldKeys.get(clip.slug);
  // Opened already, as a locked clip's load opens it: asked nothing again.
  if (held?.keyId === lock.keyId) return held;
  return openLock(cli, clip.slug, lock);
}

/**
 * `clip`'s text and the doc it is, read under `key` as the page reads it, so an edit made on the
 * doc merges with the other devices'. Throws when the content won't open under the key, worded
 * for how the key was opened (`wrongKey`).
 */
export async function readClip(
  { sealing }: Cli,
  clip: Pick<ClipPayload, "content" | "state" | "updates">,
  key: ContentKey | null,
): Promise<{ text: string; doc: Y.Doc }> {
  let opened;
  try {
    opened = await sealing.openText(clip, key);
  } catch {
    // Plain text opens whatever it holds: only content under a key fails.
    throw wrongKey(key?.opener.kind);
  }
  const doc = docOfStored(opened);
  return { text: textOf(doc).toString(), doc };
}
