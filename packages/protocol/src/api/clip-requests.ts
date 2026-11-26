import { OPAQUE_MIME } from "@copypaste/core/files";
import {
  KDF_ITERATIONS,
  KEY_KINDS,
  MAX_FILE_NAME_LENGTH,
  MAX_MIME_LENGTH,
  MAX_STORED_CRDT_STATE_BYTES,
  MAX_STORED_FILE_BYTES,
  MAX_STORED_TEXT_BYTES,
  SITE_LIMIT_BOUNDS,
} from "@copypaste/core/limits";
import { isStorableText, textBytes } from "@copypaste/core/text-size";
import * as v from "valibot";
import {
  KDF_ITERATIONS_INVALID,
  KEY_CHECK_RE,
  SALT_RE,
  SavedSnapshot,
  UUID_RE,
  base64,
  boolean,
  clipCreatedAt,
  positiveInteger,
  refusingUnless,
  salt,
  uuid,
  settingVersion,
} from "./clip-fields.ts";

const SIZE_INVALID = "size must be a whole number of bytes";

const TTL_INVALID = `ttlMinutes must be between 1 and ${SITE_LIMIT_BOUNDS.lifetimeMinutes.max}, or null`;

/** A clip's lifetime in minutes from now; `null` keeps it while in use. */
const TtlMinutes = v.nullable(
  v.pipe(
    positiveInteger(TTL_INVALID),
    v.maxValue(SITE_LIMIT_BOUNDS.lifetimeMinutes.max, TTL_INVALID),
  ),
);

const SaveClipFields = v.object({
  /**
   * Ciphertext when the clip is encrypted. Its limit here is any site's most, encrypted; the route
   * holds it to its site's `maxTextBytes` once it knows whether the clip is encrypted.
   */
  content: v.optional(
    v.pipe(
      v.string("content must be a string"),
      refusingUnless("tooLarge", (text: string) => textBytes(text) <= MAX_STORED_TEXT_BYTES),
      refusingUnless("unstorableText", isStorableText),
    ),
  ),
  /**
   * The text as a CRDT doc (`@copypaste/crdt`), base64, encrypted like `content`; sent with
   * `content` only. A save of `content` without it clears the stored state.
   */
  state: v.optional(base64("state", MAX_STORED_CRDT_STATE_BYTES)),
  /**
   * The changes a device's text holds beyond the version it merged (`baseVersion`), as one Yjs
   * update (V2), base64, encrypted like `content`: appended to the clip's text in place of
   * `content`, whatever versions others saved since. The answer brings those.
   */
  update: v.optional(base64("update", MAX_STORED_CRDT_STATE_BYTES)),
  /**
   * A Yjs snapshot (V2) of the doc `state` or `update` was taken from, its vector and deletes,
   * base64, encrypted like `content`: the server passes it on when it announces the save, so a
   * device that holds all of it needn't refetch.
   */
  snapshot: v.optional(SavedSnapshot),
  encrypted: boolean("encrypted"),
  /** The salt of the key, with `encrypted: true`; dropped otherwise. */
  salt: v.optional(v.nullable(v.string("salt must be a string or null"))),
  /**
   * A known text sealed under the key (`sealKeyCheck`), sent with `encrypted: true` and its salt:
   * a device opens it to tell a passphrase is right before revealing a burn-after-read clip.
   */
  keyCheck: v.optional(
    v.nullable(
      v.pipe(
        v.string("keyCheck must be a string or null"),
        v.regex(KEY_CHECK_RE, "keyCheck must be a key check"),
      ),
    ),
    null,
  ),
  /**
   * How the key is made (`KEY_KINDS`): from a passphrase, or from the secret a link carries; sent
   * with `encrypted: true` and its salt.
   */
  keyKind: v.optional(v.picklist(KEY_KINDS, `keyKind must be one of ${KEY_KINDS.join(", ")}`)),
  /** PBKDF2 iterations a passphrase's key was derived with, sent with its `keyKind` alone. */
  kdfIterations: v.optional(
    v.pipe(
      v.number(KDF_ITERATIONS_INVALID),
      v.check((n) => n === KDF_ITERATIONS, KDF_ITERATIONS_INVALID),
    ),
  ),
  burnAfterRead: boolean("burnAfterRead"),
  /**
   * Fail with 409 instead of updating when the name is already taken, except to the creator
   * sending the create that made the clip again under its `Idempotency-Key`: that is answered as
   * it was, with the clip as it is now.
   */
  createOnly: boolean("createOnly"),
  /** Fail with 404 instead of creating, so an editor never resurrects a burned or expired clip. */
  mustExist: boolean("mustExist"),
  /**
   * Reject with 409 and code "encryption" unless the content is under the clip's key: the salt of
   * the key it was encrypted with, or null when it is plain.
   */
  expectSalt: v.optional(v.nullable(salt("expectSalt must be a valid salt or null"))),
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
 * Conditions alone (`mustExist`, `baseVersion`, `baseCreatedAt`, `expectSalt`) change no text
 * nor setting but move the clip past `baseVersion`, so no other change sent over it can land
 * after; unannounced, other devices learn of the new version on their next load or save.
 */
export const SaveClipRequest = v.pipe(
  SaveClipFields,
  v.check(
    (body) => !body.encrypted || (typeof body.salt === "string" && SALT_RE.test(body.salt)),
    "A valid salt is required for encrypted clips",
  ),
  v.check(
    (body) => !body.encrypted || body.keyKind !== undefined,
    "keyKind is required for encrypted clips",
  ),
  v.check(
    (body) =>
      !body.encrypted || (body.keyKind === "passphrase") === (body.kdfIterations !== undefined),
    "kdfIterations is sent with a passphrase's key, and only with it",
  ),
  v.check(
    (body) => !body.encrypted || typeof body.keyCheck === "string",
    "A key check is required for encrypted clips",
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
        body.expectSalt !== undefined),
    "update is sent alone, to a clip that exists, with baseVersion, baseCreatedAt and expectSalt",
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
  // So a copy sent again under its `Idempotency-Key` while the first lands can't apply twice.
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
  // A salt sent without `encrypted: true` would read as a change of key: it is dropped, with how
  // the key is made (its kind and count).
  v.transform(({ salt, keyKind, kdfIterations, ...body }): SaveClipFields =>
    body.encrypted && salt ? { ...body, salt, keyKind, kdfIterations } : body,
  ),
);
type SaveClipInput = v.InferInput<typeof SaveClipFields>;

/** The fields a change to a clip that exists brings, as `SaveClipRequest`'s checks require. */
type ToClipThatExists = { mustExist: true; baseCreatedAt: string } & (
  | { burnAfterRead?: undefined; baseBurnVersion?: undefined }
  | { burnAfterRead: boolean; baseBurnVersion: number }
);

/** The fields of a save that may create the clip, none of which needs another. */
type ToAnyClip = { mustExist?: false | undefined } & Pick<
  SaveClipInput,
  "baseCreatedAt" | "burnAfterRead" | "baseBurnVersion"
>;

/**
 * A body `SaveClipRequest` takes, its checks of a clip that exists (`mustExist`) as types: no
 * such change compiles without the clip it names, nor a change of burn-after-read without the
 * version it was chosen at.
 */
export type SaveClipRequest = Omit<SaveClipInput, keyof ToAnyClip> & (ToClipThatExists | ToAnyClip);
export type SaveClipBody = v.InferOutput<typeof SaveClipRequest>;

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
     * "settingChanged" once the expiry changed since. Required: a copy of a change sent again
     * under its `Idempotency-Key` while the first lands is refused by it, then answered from the
     * first's record, never applied twice.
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
 * site's most here (`MAX_STORED_FILE_BYTES`), the route holds it to its site's. `salt`: the salt
 * of the key the name and bytes were encrypted with, null when they are plain; it must match the
 * clip's.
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
      salt: v.nullable(salt("Invalid salt")),
    },
    "Send the file's name, type and size.",
  ),
  v.transform(({ name, mime, size, salt }) => ({ name, mime: mime || OPAQUE_MIME, size, salt })),
);
export type NewFileRequest = v.InferOutput<typeof NewFileRequest>;

/**
 * Body of `POST /api/clip/open`: the key the reader checked its passphrase against, by its
 * salt (null for a plain clip). A burn-after-read clip under another key since is refused with
 * 409 and code "encryption", deleting nothing, for the reader to load it and try again.
 */
export const RevealClipRequest = v.object(
  { expectSalt: v.nullable(salt("expectSalt must be a valid salt or null")) },
  "Send expectSalt.",
);
export type RevealClipRequest = v.InferOutput<typeof RevealClipRequest>;

/** Whether `id` is a file id: a lower-case UUID. */
export const isFileId = (id: string) => UUID_RE.test(id);
