import * as Y from "yjs";
import type * as SharedApi from "#/shared/api";
import type { ClipPayload, SaveClipBody } from "#/shared/api";
import {
  applyStored,
  docFromState,
  encodeChangesSince,
  encodeState,
  replaceText,
  seedDoc,
  textOf,
} from "#/shared/crdt";
import { fakeOpen, fakeOpenText, fakeSeal } from "./fake-crypto";
import { clipFixture, keyedBy, world } from "./fake-world";

/** A clip with its state stored, as every save of the whole text leaves it. */
export function clipWithState(text = "hello") {
  return clipFixture({ content: text, state: fakeSeal(encodeState(seedDoc(text, text)), false) });
}

/**
 * The bodies sent to the server since the `from`th that carry `words` as plaintext, whole saves
 * and appends alike: those not sent under a key, read from the text and the update's bytes.
 */
export const sentToServerInPlain = (from: number, words: string) =>
  world.bodies.slice(from).filter((b) => {
    if (b.expectKeyId !== null && b.encrypted !== false) return false;
    const update = "update" in b && typeof b.update === "string" ? b.update : "";
    return `${b.content ?? ""}${new TextDecoder().decode(fakeOpen(update, false))}`.includes(words);
  });

/**
 * The clip as another device saves it after typing `text` over the clip's text, merging into
 * the clip's CRDT state as the app does, under the key `keyId` when given (re-keyed as it saved,
 * opened by `CLIP_PASSPHRASE`). Assign it to `world.clip`.
 */
export function savedElsewhere(text: string, keyId?: string): ClipPayload {
  const before = structuredClone(world.clip);
  if (!before) throw new Error("No clip to save over");
  // Re-keyed, it is opened by a passphrase slot of `CLIP_PASSPHRASE` (`keyedBy`).
  const clip = keyId === undefined ? before : { ...before, ...keyedBy(keyId) };
  const { doc } = clipDoc(clip);
  replaceText(doc, text, "elsewhere");
  // A whole save folds the updates in.
  world.log = [];
  world.snapshotVersion = clip.version + 1;
  return { ...storing(clip, doc), version: clip.version + 1 };
}

/** How a tab seals a part of `clip`'s doc, bound to its key id: none for an unencrypted clip. */
const asDoc = (clip: ClipPayload) =>
  clip.keyId === null ? undefined : { item: "doc" as const, keyId: clip.keyId };

/** The clip's text as a doc: its state (or a seed of its content) with its updates merged in. */
function clipDoc(clip: ClipPayload): { doc: Y.Doc; text: string } {
  const plain = clip.encrypted ? fakeOpenText(clip.content) : clip.content;
  const state = clip.state === null ? null : fakeOpen(clip.state, clip.encrypted);
  const doc = (state && docFromState(state, plain)) ?? seedDoc(plain, clip.content);
  applyStored(
    doc,
    clip.updates.map((u) => fakeOpen(u, clip.encrypted)),
  );
  return { doc, text: textOf(doc).toString() };
}

/** `clip` with `doc` as its stored text and state, and no updates beyond them. */
function storing(clip: ClipPayload, doc: Y.Doc): ClipPayload {
  const text = textOf(doc).toString();
  return {
    ...clip,
    content: clip.encrypted ? `enc:${text}` : text,
    state: fakeSeal(encodeState(doc), clip.encrypted, asDoc(clip)),
    updates: [],
  };
}

/** The text the clip holds now, its updates merged in. */
export const serverText = () => (world.clip ? clipDoc(world.clip).text : null);

/** The clip's content as the server would store it once folded: the text, sealed if encrypted. */
export function serverContent() {
  const text = serverText();
  if (text === null || !world.clip) return undefined;
  return world.clip.encrypted ? `enc:${text}` : text;
}

/**
 * The version that last wrote `clip`'s text and state: a write a test made itself, which no save
 * recorded, counts as made at the version the clip has when first seen here.
 */
export function stateWriteVersion(clip: ClipPayload) {
  const { content, state } = world.stateWrite;
  if (clip.content !== content || clip.state !== state) {
    world.stateWrite = { version: clip.version, content: clip.content, state: clip.state };
  }
  return world.stateWrite.version;
}

/**
 * Appends `update` (sealed) to the clip at the next version, as the server does: kept in the
 * clip's `updates`, its content and state unchanged.
 */
export function appendToClip(update: string) {
  const clip = world.clip;
  if (!clip) throw new Error("No clip to append to");
  stateWriteVersion(clip);
  const seq = clip.version + 1;
  world.log.push({ seq, update });
  world.clip = { ...clip, updates: [...clip.updates, update], version: seq };
  return seq;
}

/** Another device appends `stored` (`encodeChangesSince`), sealed as the clip is. */
export function appendedUpdateElsewhere(stored: Uint8Array) {
  const clip = world.clip;
  if (!clip) throw new Error("No clip to append to");
  appendToClip(fakeSeal(stored, clip.encrypted, asDoc(clip)));
}

/** Another device types `text` over the clip's text and appends it, as the app does. */
export function appendedElsewhere(text: string) {
  const clip = world.clip;
  if (!clip) throw new Error("No clip to append to");
  const { doc } = clipDoc(clip);
  const before = Y.encodeStateVector(doc);
  replaceText(doc, text, "elsewhere");
  appendToClip(fakeSeal(encodeChangesSince(doc, before), clip.encrypted, asDoc(clip)));
}

/**
 * What a save refused as behind lacks, as the server's response holds it: the snapshot of the
 * clip's stored state, as the device that wrote it would have sent it, and the updates on top of
 * it. None without a state of the clip's text: one a test wrote over the text alone stands for
 * text saved without its state, which clears it.
 */
export function catchUpOf(clip: ClipPayload): SharedApi.CatchUp | undefined {
  if (clip.state === null) return undefined;
  const plain = clip.encrypted ? fakeOpenText(clip.content) : clip.content;
  const doc = docFromState(fakeOpen(clip.state, clip.encrypted), plain);
  if (!doc) return undefined;
  const snapshot = fakeSeal(Y.encodeSnapshotV2(Y.snapshot(doc)), clip.encrypted);
  return { version: clip.version, createdAt: clip.createdAt, snapshot, updates: clip.updates };
}

/**
 * Whether `sent`, over `baseVersion`, goes over the version its own save beside it wrote, with
 * its state.
 */
export function isBesideOwnSave(
  sent: Pick<SaveClipBody, "besideSaveId" | "baseVersion">,
  clip: ClipPayload,
) {
  const { lastSave } = world;
  return (
    sent.besideSaveId !== undefined &&
    sent.baseVersion !== undefined &&
    lastSave?.id === sent.besideSaveId &&
    lastSave.version === clip.version &&
    clip.version === sent.baseVersion + 1 &&
    // Like the server: one saved without its state regrew the text from its own seed.
    clip.state !== null
  );
}
