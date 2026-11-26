import { ApiError } from "@copypaste/client/api";
import { randomUuid } from "@copypaste/client/http";
import { needsFold } from "@copypaste/client/sealing";
import { lifetimeName, offersLifetime } from "@copypaste/core/limits";
import { textFits } from "@copypaste/core/text-size";
import {
  applyStored,
  encodeChangesSince,
  holdsAll,
  encodeState,
  removeUnstorable,
  replaceText,
  textOf,
  updateFromStored,
} from "@copypaste/crdt/text-state";
import type { ClipPayload } from "@copypaste/protocol/api";
import * as Y from "yjs";
import { CliError } from "./cli-error.ts";
import { assertMay, type Cli, keyFor, loadClip, readClip, untilAnswered } from "./clips.ts";
import { REFUSAL_WORDS } from "./failure-words.ts";
import { newPassphrase } from "./passphrase.ts";

/** How a clip the CLI makes is set up; it changes nothing on a clip that exists. */
export type NewClip = {
  /** Whether it is encrypted under a passphrase asked for now (`--encrypt`). */
  encrypt: boolean;
  /** The secret of the secret link it is encrypted under, in place of a passphrase; null: none. */
  linkSecret: string | null;
  burnAfterRead: boolean;
  /** Its lifetime in minutes; null keeps it while in use; undefined, the server's default. */
  ttlMinutes: number | null | undefined;
};

/** How many times a write is taken again over what others saved meanwhile, as the page merges. */
export const MAX_WRITE_ATTEMPTS = 3;

/** Whether `err` says the clip moved or went since it was read: read it again, redo the change. */
const movedOn = (err: unknown) => err instanceof ApiError && (err.clipMovedOn || err.clipGone);

/** Origin of the CLI's own edits to a doc. */
const CLI_EDIT = "cli";

/** Throws, as the site would refuse it, for a text past what the site's clips hold. */
export async function assertFits(cli: Cli, text: string) {
  const { maxTextBytes } = await cli.limits();
  if (textFits(text, maxTextBytes)) return;
  const limit = `${Math.floor(maxTextBytes / 1024)} KB`;
  const why = `The text is over ${limit}, this site's limit for a clip. Attach it as a file instead.`;
  throw new CliError("refused", why, "tooLarge");
}

/** Throws, before asking, for a lifetime the site doesn't offer, naming those it does. */
async function assertOffered(cli: Cli, newClip: NewClip) {
  if (newClip.ttlMinutes === undefined) return;
  const limits = await cli.limits();
  if (offersLifetime(limits, newClip.ttlMinutes)) return;
  const offered = limits.lifetimes.map(lifetimeName).join(", ");
  throw new CliError("usage", `This site offers clips that last ${offered}.`);
}

/**
 * Makes the clip `slug` holding `text` (`newClipRequest`, as the home page makes it): under
 * `newClip`'s settings, encrypted with a new passphrase or a secret link's key when asked, sent
 * again while its answer
 * may be lost. Returns the key it was sealed under (null: plain); null in place of that, changing
 * nothing, when the name holds a clip by then.
 */
export async function createClip(
  cli: Cli,
  slug: string,
  text: string,
  newClip: NewClip,
): Promise<{ key: CryptoKey | null } | null> {
  const { api, io, sealing } = cli;
  await assertOffered(cli, newClip);
  const { body, key } = await sealing.newClipRequest({
    text,
    passphrase: newClip.encrypt ? await newPassphrase(io) : null,
    linkSecret: newClip.linkSecret,
    burnAfterRead: newClip.burnAfterRead,
    ttlMinutes: newClip.ttlMinutes,
  });
  try {
    await untilAnswered(cli, (idempotencyKey) => api.save(slug, body, { idempotencyKey }));
    return { key };
  } catch (err) {
    if (err instanceof ApiError && err.code === "nameTaken") return null;
    throw err;
  }
}

/**
 * The clip `slug` names, whole, to change: null when there is none. Throws for one sealed to this
 * device (burn-after-read, made elsewhere), which only its creator may change.
 */
async function clipToChange(cli: Cli, slug: string): Promise<ClipPayload | null> {
  const clip = await loadClip(cli, slug);
  if (clip) assertMay("edit", clip);
  return clip;
}

/** What the CLI says when a whole save removed `count` characters no clip can store. */
export const removedUnstorable = (count: number) =>
  `Removed ${count} null ${count === 1 ? "character" : "characters"}, which no clip can store.\n`;

/**
 * Saves `text` in place of `clip`'s, on the doc read from it, as the page saves its whole text:
 * each character no clip can store (`removeUnstorable`, a NUL another device appended) removed
 * first, which the server would otherwise refuse for good, said on stderr once saved.
 */
async function saveWhole(cli: Cli, clip: ClipPayload, key: CryptoKey | null, text: string) {
  const { doc } = await readClip(cli, clip, key);
  replaceText(doc, text, CLI_EDIT);
  const removed = removeUnstorable(doc, CLI_EDIT);
  const sealed = await cli.sealing.sealText(key, clip.salt, {
    text: textOf(doc).toString(),
    state: encodeState(doc),
    snapshot: Y.encodeSnapshotV2(Y.snapshot(doc)),
    createdAt: clip.createdAt,
  });
  const { encrypted: _encrypted, ...fields } = sealed;
  await cli.api.saveText(clip.slug, {
    ...fields,
    baseVersion: clip.version,
    baseCreatedAt: clip.createdAt,
    mustExist: true,
    saveId: randomUuid(),
  });
  // Said once saved: a try refused for a newer version reads and removes them again.
  if (removed > 0) cli.io.stderr(removedUnstorable(removed));
}

/**
 * The words an append adds, across every try of the command. `update` is the Yjs update that
 * added them on `madeFor` (a clip's `createdAt`); `mayHaveLanded` once a copy of it went
 * unanswered, so only merging that same update in, never inserting the words again, is safe.
 */
export type Appending = {
  added: string;
  update: Uint8Array<ArrayBuffer> | null;
  madeFor: string | null;
  mayHaveLanded: boolean;
};

/** What an append that may have landed says when the clip changed past telling whether it did. */
export const APPEND_MAY_HAVE_LANDED =
  "The words may have been added before the clip changed. Read it before appending again.";

/** The append that may have landed, past telling whether it did. */
const mayHaveLanded = () => new CliError("offline", APPEND_MAY_HAVE_LANDED, "mayHaveLanded");

/**
 * Adds `appending`'s words to `doc`, read from the clip made at `createdAt`, and returns the
 * update that adds them. Once a copy may have landed on this clip, merges that same update in:
 * null when `doc` holds it already (it landed), and throws `mayHaveLanded` when `doc` can't take
 * it (the clip was re-keyed or rebuilt since), which leaves no way to tell. Otherwise inserts
 * the words at its end afresh, keeping that update in `appending`.
 */
export function addWordsTo(doc: Y.Doc, createdAt: string, appending: Appending) {
  const before = Y.encodeStateVector(doc);
  if (appending.update && appending.mayHaveLanded && appending.madeFor === createdAt) {
    const raw = updateFromStored(appending.update);
    if (raw === null) throw new Error("An append's update isn't in its stored form");
    // The changes the update makes: `doc` holding them all is the append having landed.
    const itsChanges = Y.parseUpdateMetaV2(raw).to;
    if (holdsAll(doc, itsChanges)) return null;
    applyStored(doc, [appending.update], CLI_EDIT);
    // Missing what it was made on, Yjs holds it aside unmerged.
    if (!holdsAll(doc, itsChanges)) throw mayHaveLanded();
    return encodeChangesSince(doc, before);
  }
  const text = textOf(doc);
  text.insert(text.length, appending.added);
  const update = encodeChangesSince(doc, before);
  Object.assign(appending, { update, madeFor: createdAt, mayHaveLanded: false });
  return update;
}

/**
 * Appends `appending`'s words to `clip`'s text as one update, as the page appends what it types,
 * sent again while its answer may be lost (`untilAnswered`): a copy of an update merges into
 * the text once. Past what an update may hold, or once the clip's log is full (`needsFold`),
 * saves the whole text instead. Sends nothing when the clip already holds the update.
 */
async function appendTo(cli: Cli, clip: ClipPayload, key: CryptoKey | null, appending: Appending) {
  const { doc } = await readClip(cli, clip, key);
  const update = addWordsTo(doc, clip.createdAt, appending);
  if (update === null) return;
  const whole = textOf(doc).toString();
  await assertFits(cli, whole);
  try {
    const sealed = await cli.sealing.sealAppend(key, clip.salt, {
      update,
      snapshot: Y.encodeSnapshotV2(Y.snapshot(doc)),
      version: clip.version,
      createdAt: clip.createdAt,
    });
    const body = { ...sealed, saveId: randomUuid() };
    await untilAnswered(cli, () => cli.api.append(clip.slug, body), {
      retrying: (waiting) => {
        if (waiting) appending.mayHaveLanded = true;
      },
    });
  } catch (err) {
    if (!needsFold(err)) throw err;
    await saveWhole(cli, clip, key, whole);
  }
}

/**
 * Writes to the clip `slug` names: `change` applied to the clip as it is, or, when the name holds
 * none, `created` made under `newClip`. Read again and redone while the clip moves on meanwhile
 * (`movedOn`), up to `MAX_WRITE_ATTEMPTS` times. Returns whether it made the clip.
 */
async function writeClip(
  cli: Cli,
  slug: string,
  created: string,
  newClip: NewClip,
  change: (clip: ClipPayload, key: CryptoKey | null) => Promise<void>,
): Promise<boolean> {
  await assertFits(cli, created);
  let key: CryptoKey | null = null;
  let keyedFor: string | null = null;
  for (let attempt = 1; ; attempt++) {
    const clip = await clipToChange(cli, slug);
    try {
      if (!clip) {
        if (await createClip(cli, slug, created, newClip)) return true;
        // Made elsewhere meanwhile: changed as it is, on the next turn.
        if (attempt >= MAX_WRITE_ATTEMPTS)
          throw new CliError("failed", "The clip keeps changing. Try again.");
        continue;
      }
      // A clip re-keyed meanwhile asks for its passphrase again.
      if (keyedFor !== clip.salt) [key, keyedFor] = [await keyFor(cli, clip), clip.salt];
      await change(clip, key);
      return false;
    } catch (err) {
      if (!movedOn(err) || attempt >= MAX_WRITE_ATTEMPTS) throw err;
    }
  }
}

/**
 * Puts `text` in the clip `slug` names, in place of what it holds; makes the clip under `newClip`
 * when there is none. Returns whether it made the clip.
 */
export function putText(cli: Cli, slug: string, text: string, newClip: NewClip): Promise<boolean> {
  return writeClip(cli, slug, text, newClip, async (clip, key) => {
    await assertFits(cli, text);
    await saveWhole(cli, clip, key, text);
  });
}

/**
 * Adds `text` at the end of the clip `slug` names; makes the clip holding it under `newClip` when
 * there is none. Returns whether it made the clip.
 */
export async function appendText(
  cli: Cli,
  slug: string,
  text: string,
  newClip: NewClip,
): Promise<boolean> {
  // One append across every try, so a try after one that landed adds the words no more.
  const appending: Appending = { added: text, update: null, madeFor: null, mayHaveLanded: false };
  try {
    return await writeClip(cli, slug, text, newClip, (clip, key) =>
      appendTo(cli, clip, key, appending),
    );
  } catch (err) {
    // Out of tries with a copy that may have landed: refused or not, the words may be there.
    if (appending.mayHaveLanded && movedOn(err)) throw mayHaveLanded();
    throw err;
  }
}

/**
 * Deletes the clip `slug` names for everyone, once the person says so at the terminal or the
 * script passes `confirmed`: anyone with its link may (`canDo`), but only the device that made a
 * burn-after-read clip. Throws when there is none, it isn't agreed, or the server refuses.
 */
export async function removeClip(cli: Cli, slug: string, confirmed: boolean): Promise<void> {
  const clip = await loadClip(cli, slug);
  if (!clip) throw new CliError("notFound", REFUSAL_WORDS.notFound);
  // Refused before asking, which would agree to nothing.
  assertMay("delete", clip);
  const agreed =
    confirmed ||
    (cli.io.interactive && (await cli.io.confirm("Delete this clip for everyone? [y/N] ")));
  if (!agreed) {
    throw new CliError(
      "confirm",
      cli.io.interactive ? "Not deleted." : "Run again with --yes to delete it.",
    );
  }
  const ref = { slug, createdAt: clip.createdAt };
  await untilAnswered(cli, (idempotencyKey) => cli.api.remove(ref, { idempotencyKey }));
}
