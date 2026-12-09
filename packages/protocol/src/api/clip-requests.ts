import { OPAQUE_MIME } from "@copypaste/core/files";
import {
  MAX_FILE_NAME_LENGTH,
  MAX_MIME_LENGTH,
  MAX_STORED_CRDT_STATE_BYTES,
  MAX_STORED_FILE_BYTES,
  MAX_STORED_TEXT_BYTES,
  SITE_LIMIT_BOUNDS,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import { isStorableText, textBytes } from "@copypaste/core/text-size";
import * as v from "valibot";
import { TakenEntries } from "./clip-entries.ts";
import {
  KEY_ID_RE,
  SavedSnapshot,
  UUID_RE,
  base64,
  boolean,
  clipCreatedAt,
  positiveInteger,
  refusingUnless,
  keyId,
  keyProof,
  uuid,
  settingVersion,
  fixedBase64,
} from "./clip-fields.ts";
import { EntryKey } from "./entry-key.ts";
import { KeySlots } from "./key-slots.ts";

const SIZE_INVALID = "size must be a whole number of bytes";

const TTL_INVALID = `ttlMinutes must be between 1 and ${SITE_LIMIT_BOUNDS.lifetimeMinutes.max}, or null`;

/** A clip's lifetime in minutes from now; `null` keeps it while in use. */
const TtlMinutes = v.nullable(
  v.pipe(
    positiveInteger(TTL_INVALID),
    v.maxValue(SITE_LIMIT_BOUNDS.lifetimeMinutes.max, TTL_INVALID),
  ),
);

/**
 * A clip's whole text, ciphertext when the clip is encrypted. Its limit here is any site's most,
 * encrypted; the route holds it to its site's `maxTextBytes` once it knows whether the clip is
 * encrypted.
 */
export const ClipContent = v.pipe(
  v.string("content must be a string"),
  refusingUnless("tooLarge", (text: string) => textBytes(text) <= MAX_STORED_TEXT_BYTES),
  refusingUnless("unstorableText", isStorableText),
);

const SaveClipFields = v.object({
  /** The clip's whole text (`ClipContent`). */
  content: v.optional(ClipContent),
  /**
   * The text as a CRDT doc (`@copypaste/crdt`), base64, encrypted like `content`; sent with
   * `content` only. A save of `content` without it clears the stored state.
   */
  state: v.optional(base64("state", MAX_STORED_CRDT_STATE_BYTES)),
  /**
   * The changes a device's text holds beyond the version it merged (`baseVersion`), as one Yjs
   * update (V2), base64, encrypted like `content`: appended to the clip's text in place of
   * `content`, whatever versions others saved since. The response carries those.
   */
  update: v.optional(base64("update", MAX_STORED_CRDT_STATE_BYTES)),
  /**
   * The entries `update` merges into the text (`TakenEntries`), which the clip gives up as it
   * stores the update; sent with `update` only. Refused with 409 and code "entriesChanged",
   * storing nothing, once another device took any of them.
   */
  entries: v.optional(TakenEntries),
  /**
   * A Yjs snapshot (V2) of the doc `state` or `update` was taken from, its vector and deletes,
   * base64, encrypted like `content`: the server passes it on when it announces the save, so a
   * device that holds all of it needn't refetch.
   */
  snapshot: v.optional(SavedSnapshot),
  /**
   * With `true`, the create of an encrypted clip: sent with `keyId`, `keySlots`, `keyProof` and
   * `entryKey`.
   */
  encrypted: boolean("encrypted"),
  /** The new clip's key id (`ClipMeta`'s `keyId`), with `encrypted: true`; dropped otherwise. */
  keyId: v.optional(v.nullable(v.string("keyId must be a string or null"))),
  /**
   * The slots of a new encrypted clip, each wrapping its key's root secret
   * (`@copypaste/crypto/clip-keys`): sent with `keyProof` to create it, never with `mustExist`. A
   * create that finds the name taken without `createOnly` saves its text alone, under the new
   * key's id, which the clip there is not under ("encryption").
   */
  keySlots: v.optional(KeySlots),
  /** The new key's write proof (`writeProof`), sent with `keySlots`: the server keeps its hash. */
  keyProof: v.optional(keyProof("keyProof")),
  /** The new key's entry key pair (`EntryKey`), sent with `keySlots`. */
  entryKey: v.optional(EntryKey),
  burnAfterRead: boolean("burnAfterRead"),
  /**
   * Fail with 409 instead of updating when the name is already taken, except to the creator
   * retrying the create that made the clip under its `Idempotency-Key`: that gets the response
   * it got first, with the clip as it is now.
   */
  createOnly: boolean("createOnly"),
  /** Fail with 404 instead of creating, so an editor never resurrects a burned or expired clip. */
  mustExist: boolean("mustExist"),
  /**
   * Reject with 409 and code "encryption" unless the content is under the clip's key: the id of the
   * key it was encrypted with, or null when it is unencrypted.
   */
  expectKeyId: v.optional(v.nullable(keyId("expectKeyId must be a valid key id or null"))),
  /**
   * The version the content was typed on: refused with 409 and code "stale" once the clip is past
   * it. Without it, the content replaces whatever the clip holds (last write wins).
   */
  baseVersion: v.optional(positiveInteger("baseVersion must be a positive integer")),
  /**
   * The `createdAt` of the clip the content was typed on, or a setting changed on; required with
   * `mustExist`. Refused with 409 once the name holds another clip, whatever its version: code
   * "stale" for content (its device merges what is there now), "replaced" for a setting alone.
   */
  baseCreatedAt: v.optional(clipCreatedAt("baseCreatedAt")),
  /**
   * The clip's `burnVersion` a change of `burnAfterRead` was chosen at, required with it and
   * `mustExist`: refused with 409 and code "settingChanged" once burn-after-read changed since,
   * whatever else moved the clip.
   */
  baseBurnVersion: v.optional(settingVersion("baseBurnVersion")),
  /** A text save's own id, a UUID the device makes for each request it sends. */
  saveId: v.optional(uuid("saveId must be a UUID")),
  /**
   * The id of this device's save still in flight when this one was taken over the same
   * `baseVersion`: when that save alone wrote since, this one goes over the version it wrote.
   */
  besideSaveId: v.optional(uuid("besideSaveId must be a UUID")),
  /**
   * Lifetime of a new clip in minutes; `null` keeps it while in use; left out, the site's
   * default. Refused with 409 and code "lifetimeNotOffered" unless the site offers it. Ignored
   * when updating.
   */
  ttlMinutes: v.optional(TtlMinutes),
});

type SaveClipFields = v.InferOutput<typeof SaveClipFields>;

/**
 * Body of `PUT /api/clip`: creates the clip if it doesn't exist, otherwise updates it.
 * Conditions alone (`mustExist`, `baseVersion`, `baseCreatedAt`, `expectKeyId`) change no text
 * nor setting but move the clip past `baseVersion`, so no other change sent over it can commit
 * after; unannounced, other devices learn of the new version on their next load or save.
 */
export const SaveClipRequest = v.pipe(
  SaveClipFields,
  v.check(
    (body) => !body.encrypted || (typeof body.keyId === "string" && KEY_ID_RE.test(body.keyId)),
    "A valid key id is required for encrypted clips",
  ),
  v.check(
    (body) =>
      (body.keySlots === undefined) === (body.keyProof === undefined) &&
      (body.keySlots === undefined) === (body.entryKey === undefined),
    "keySlots, keyProof and entryKey are sent together",
  ),
  v.check(
    (body) => (body.encrypted === true) === (body.keySlots !== undefined),
    "An encrypted clip is created with its keySlots, keyProof and entryKey",
  ),
  // Its key changes through `RekeyClipRequest`, with its slots and its files' keys.
  v.check(
    (body) => body.encrypted === undefined || body.mustExist !== true,
    "encrypted is sent only to create a clip",
  ),
  v.check(
    (body) => body.state === undefined || body.content !== undefined,
    "state is sent only with content",
  ),
  v.check(
    (body) =>
      body.update === undefined ||
      (body.content === undefined &&
        body.encrypted === undefined &&
        body.burnAfterRead === undefined &&
        body.mustExist === true &&
        body.baseVersion !== undefined &&
        body.baseCreatedAt !== undefined &&
        body.expectKeyId !== undefined),
    "update is sent alone, to a clip that exists, with baseVersion, baseCreatedAt and expectKeyId",
  ),
  v.check(
    (body) => body.entries === undefined || body.update !== undefined,
    "entries is sent only with update",
  ),
  // Peers that have every update in the vector take the version as merged: it must be the save's.
  v.check(
    (body) => body.snapshot === undefined || body.state !== undefined || body.update !== undefined,
    "snapshot is sent only with state or update",
  ),
  v.check(
    (body) =>
      body.besideSaveId === undefined ||
      (body.saveId !== undefined &&
        body.baseVersion !== undefined &&
        (body.content !== undefined || body.update !== undefined)),
    "besideSaveId is sent only with a text save's saveId and baseVersion",
  ),
  v.check(
    (body) => body.baseBurnVersion === undefined || body.burnAfterRead !== undefined,
    "baseBurnVersion is sent only with burnAfterRead",
  ),
  // Every change to a clip that exists names that clip, as `ClipRef` does elsewhere.
  v.check(
    (body) => !body.mustExist || body.baseCreatedAt !== undefined,
    "A change to a clip that exists needs baseCreatedAt",
  ),
  // So a retry under its `Idempotency-Key` sent while the first copy commits can't apply twice.
  v.check(
    (body) =>
      !body.mustExist || body.burnAfterRead === undefined || body.baseBurnVersion !== undefined,
    "A change of burnAfterRead to a clip that exists needs baseBurnVersion",
  ),
  // A state replaces the stored one whole, so it may only replace the one it merged.
  v.check(
    (body) => body.state === undefined || !body.mustExist || body.baseVersion !== undefined,
    "An update with state needs baseVersion",
  ),
  // A key id sent without `encrypted: true` names no key: it is dropped.
  v.transform(({ keyId, ...body }): SaveClipFields =>
    body.encrypted && keyId ? { ...body, keyId } : body,
  ),
);
type SaveClipInput = v.InferInput<typeof SaveClipFields>;

/**
 * The fields a change to a clip that exists brings, as `SaveClipRequest`'s checks require: never
 * a key, which a rekey changes.
 */
type ToClipThatExists = {
  mustExist: true;
  baseCreatedAt: string;
  encrypted?: undefined;
  keyId?: undefined;
  keySlots?: undefined;
  keyProof?: undefined;
} & (
  | { burnAfterRead?: undefined; baseBurnVersion?: undefined }
  | { burnAfterRead: boolean; baseBurnVersion: number }
);

/** The fields of a save that may create the clip, none of which needs another. */
type ToAnyClip = { mustExist?: false | undefined } & Pick<
  SaveClipInput,
  | "baseCreatedAt"
  | "burnAfterRead"
  | "baseBurnVersion"
  | "encrypted"
  | "keyId"
  | "keySlots"
  | "keyProof"
>;

/**
 * A body `SaveClipRequest` takes, its checks of a clip that exists (`mustExist`) as types: no
 * such change compiles without the clip it names, nor a change of burn-after-read without the
 * version it was chosen at.
 */
export type SaveClipRequest = Omit<SaveClipInput, keyof ToAnyClip> & (ToClipThatExists | ToAnyClip);
export type SaveClipBody = v.InferOutput<typeof SaveClipRequest>;

/**
 * Whether a save changes burn-after-read and nothing else: no text, no encryption, no key. Its
 * conditions aside, it is a change of that setting alone (`changeBurn`), not an edit.
 */
export const changesBurnAlone = (
  body: Pick<SaveClipBody, "burnAfterRead" | "content" | "update" | "encrypted" | "keyId">,
): boolean =>
  body.burnAfterRead !== undefined &&
  body.content === undefined &&
  body.update === undefined &&
  body.encrypted === undefined &&
  body.keyId === undefined;

/**
 * Body of `POST /api/clip/extend`: add `minutes` to the expiry, or (creator only) give the
 * clip a new lifetime from now, `ttlMinutes`, refused with 409 and code "lifetimeNotOffered"
 * unless the site offers it.
 */
export const ChangeExpiryRequest = v.pipe(
  v.object({
    minutes: v.optional(positiveInteger("minutes must be a positive integer")),
    ttlMinutes: v.optional(TtlMinutes),
    /**
     * The clip's `expiryVersion` the change was chosen at: refused with 409 and code
     * "settingChanged" once the expiry changed since. Required: a retry of a change under its
     * `Idempotency-Key` sent while the first copy commits is refused by it, then given the
     * response recorded for the first, never applied twice.
     */
    baseExpiryVersion: settingVersion("baseExpiryVersion"),
  }),
  v.check(
    (body) => (body.minutes === undefined) !== (body.ttlMinutes === undefined),
    "Send either minutes or ttlMinutes",
  ),
  v.transform(({ minutes, ttlMinutes, ...change }) =>
    minutes !== undefined ? { minutes, ...change } : { ttlMinutes: ttlMinutes ?? null, ...change },
  ),
);
export type ChangeExpiryRequest = v.InferOutput<typeof ChangeExpiryRequest>;

/**
 * Body of `POST /api/clip/files`: registers an upload. `size` is as stored: up to any
 * site's most here (`MAX_STORED_FILE_BYTES`), the route holds it to its site's. `keyId`: the id of
 * the key the name and bytes were encrypted with, null when they are unencrypted; it must match the
 * clip's, refused with 409 and code "fileEncryptionChanged" otherwise. `wrappedKey`: the file's
 * own key wrapped under the clip's content key (`wrapFileKey`), sent with a key id and only with
 * one.
 */
export const NewFileRequest = v.pipe(
  v.object(
    {
      name: v.pipe(
        v.string("Invalid file name"),
        v.minLength(1, "Invalid file name"),
        v.maxLength(MAX_FILE_NAME_LENGTH, "Invalid file name"),
        v.check(isStorableText, "Invalid file name"),
      ),
      mime: v.pipe(
        v.string("Invalid mime type"),
        v.maxLength(MAX_MIME_LENGTH, "Invalid mime type"),
      ),
      size: v.pipe(
        v.number(SIZE_INVALID),
        refusingUnless("emptyFile", (size: number) => size !== 0),
        v.integer(SIZE_INVALID),
        v.minValue(1, SIZE_INVALID),
        refusingUnless("fileTooLarge", (size: number) => size <= MAX_STORED_FILE_BYTES),
      ),
      keyId: v.nullable(keyId("Invalid key id")),
      wrappedKey: v.optional(v.nullable(fixedBase64("wrappedKey", WRAPPED_KEY_LENGTH)), null),
    },
    "Send the file's name, type and size.",
  ),
  v.check(
    ({ keyId, wrappedKey }) => (keyId === null) === (wrappedKey === null),
    "wrappedKey is sent with a keyId, and only with one",
  ),
  v.transform(({ name, mime, size, keyId, wrappedKey }) => ({
    name,
    mime: mime || OPAQUE_MIME,
    size,
    keyId,
    wrappedKey,
  })),
);
export type NewFileRequest = v.InferOutput<typeof NewFileRequest>;

/**
 * Body of `POST /api/clip/reveal`: the key the reader checked its passphrase against, by its
 * key id (null for an unencrypted clip). A burn-after-read clip under another key since is refused
 * with 409 and code "encryption", deleting nothing, for the reader to load it and try again.
 */
export const RevealClipRequest = v.object(
  { expectKeyId: v.nullable(keyId("expectKeyId must be a valid key id or null")) },
  "Send expectKeyId.",
);
export type RevealClipRequest = v.InferOutput<typeof RevealClipRequest>;

/** Whether `id` is a file id: a lower-case UUID. */
export const isFileId = (id: string) => UUID_RE.test(id);
