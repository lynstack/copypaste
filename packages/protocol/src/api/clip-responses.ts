import { KEY_KINDS } from "@copypaste/core/limits";
import * as v from "valibot";

/** `size` is in bytes as stored (ciphertext size when the clip is encrypted). */
export const ClipFile = v.object({
  id: v.string(),
  /** Plain file name, or ciphertext of {"name","mime"} when the clip is encrypted. */
  name: v.string(),
  mime: v.string(),
  size: v.number(),
  createdAt: v.string(),
  /** When the server deletes it, whatever the clip's expiry; past it, requests find it gone. */
  expiresAt: v.string(),
  /** A signed download URL, present only in the reveal (`POST /open`) response. */
  url: v.optional(v.string()),
});
export type ClipFile = v.InferOutput<typeof ClipFile>;

/** A clip without its content, returned when an update didn't need to echo it back. */
export const ClipMeta = v.object({
  slug: v.string(),
  encrypted: v.boolean(),
  salt: v.nullable(v.string()),
  /** How the key is made (`KEY_KINDS`); null exactly when the clip is plain. */
  keyKind: v.nullable(v.picklist(KEY_KINDS)),
  /** PBKDF2 iterations a passphrase's key is derived with; null for any other clip. */
  kdfIterations: v.nullable(v.number()),
  burnAfterRead: v.boolean(),
  version: v.number(),
  /** How many times burn-after-read, and the expiry, changed: what a change of each goes over. */
  burnVersion: v.pipe(v.number(), v.integer(), v.minValue(0)),
  expiryVersion: v.pipe(v.number(), v.integer(), v.minValue(0)),
  /** Times are ISO 8601 strings. */
  createdAt: v.string(),
  updatedAt: v.string(),
  /** `null` while the clip is kept while in use: its expiry moves with each open and write. */
  expiresAt: v.nullable(v.string()),
  /**
   * Days a clip kept while in use lasts past its last open or write, as the site set them when it
   * began to be kept so; `null` while it has a fixed expiry.
   */
  keptDays: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))),
  isOwner: v.boolean(),
  files: v.array(ClipFile),
});
export type ClipMeta = v.InferOutput<typeof ClipMeta>;

/**
 * The whole clip; `content` and `state` are ciphertext when `encrypted`. `state` is null until a
 * save sends one.
 */
export const ClipPayload = v.object({
  ...ClipMeta.entries,
  content: v.string(),
  state: v.nullable(v.string()),
  /**
   * Yjs updates (V2, base64, sealed like `content`) the text holds beyond `state`, oldest first:
   * the text is `state` with each merged in.
   */
  updates: v.array(v.string()),
});
export type ClipPayload = v.InferOutput<typeof ClipPayload>;

const ClipSealedFields = {
  slug: v.string(),
  sealed: v.literal(true),
  /** Which clip, of those the name has held, is sealed: the reveal names it. */
  createdAt: v.string(),
  expiresAt: v.nullable(v.string()),
};

/** A sealed, encrypted clip's key: its salt and its key check, and how the key is made. */
const SealedKeyFields = {
  ...ClipSealedFields,
  encrypted: v.literal(true),
  salt: v.string(),
  keyCheck: v.string(),
};

/**
 * Returned instead of content for burn-after-read clips opened by someone other than the owner.
 * An encrypted one comes with its key's salt, how its key is made, and its key check, a known
 * text sealed under the key, so a device can tell a passphrase or a link's key is right before
 * the reveal deletes the clip; a plain one with none of them.
 */
export const ClipSealed = v.variant("encrypted", [
  v.variant("keyKind", [
    v.object({
      ...SealedKeyFields,
      keyKind: v.literal("passphrase"),
      kdfIterations: v.number(),
    }),
    v.object({ ...SealedKeyFields, keyKind: v.literal("link"), kdfIterations: v.null() }),
  ]),
  v.object({
    ...ClipSealedFields,
    encrypted: v.literal(false),
    salt: v.null(),
    keyCheck: v.null(),
    keyKind: v.null(),
    kdfIterations: v.null(),
  }),
]);
export type ClipSealed = v.InferOutput<typeof ClipSealed>;

/** Response of `GET /api/clip`. */
export const ClipGetResponse = v.object({ clip: v.union([ClipSealed, ClipPayload]) });
export type ClipGetResponse = v.InferOutput<typeof ClipGetResponse>;

/** Response of `POST /api/clip/open`: `burned` when this reveal deleted the clip. */
export const ClipOpenResponse = v.object({ clip: ClipPayload, burned: v.boolean() });

/**
 * `PUT /api/clip`: creating returns the full clip and the creator's owner token; updating
 * returns metadata only (the caller already has the content it just sent). `replayed`: the save
 * was carried out before, under the same `Idempotency-Key`, and `clip` is the clip as it is now,
 * which may have moved past the version the save wrote.
 */
export const ClipSaveResponse = v.variant("created", [
  v.object({ created: v.literal(true), clip: ClipPayload, ownerToken: v.string() }),
  v.object({
    created: v.literal(false),
    clip: ClipMeta,
    replayed: v.optional(v.literal(true)),
  }),
]);
export type ClipSaveResponse = v.InferOutput<typeof ClipSaveResponse>;

/** `PUT /api/clip` with an `update`: metadata, and what the device merges. */
export const ClipAppendResponse = v.object({
  created: v.literal(false),
  clip: ClipMeta,
  /** The updates others saved since its `baseVersion`, oldest first, sealed. */
  missed: v.array(v.string()),
  /** The updates the text holds beyond its state now, and their bytes. */
  log: v.object({ updates: v.number(), bytes: v.number() }),
});
export type ClipAppendResponse = v.InferOutput<typeof ClipAppendResponse>;

/**
 * What a text save refused for being behind lacks, when it can be caught up without loading the
 * clip: what the stored state holds, as a Yjs snapshot (V2) its writer sent with it, and the
 * updates saved on top of it, oldest first, all sealed like `content`, at `version` of the clip
 * made at `createdAt`. A device whose doc holds the snapshot merges the updates and sends again.
 */
export const CatchUp = v.object({
  version: v.number(),
  createdAt: v.string(),
  snapshot: v.string(),
  updates: v.array(v.string()),
});
export type CatchUp = v.InferOutput<typeof CatchUp>;

/** The body of a "stale" refusal beside its `error` and `code`: what the device lacks, if sent. */
export const StaleRefusal = v.object({ catchUp: v.optional(CatchUp) });

/** `POST /api/clip/extend`: the clip as the expiry change left it, at its new version. */
export const ExpiryResponse = v.object({ clip: ClipMeta });
export type ExpiryResponse = v.InferOutput<typeof ExpiryResponse>;

export const OkResponse = v.object({ ok: v.literal(true) });

/** A short-lived signed URL to download a file. */
export const FileUrlResponse = v.object({ url: v.string() });

/** A registered upload, the pre-signed URL to put its bytes to, and headers to send with them. */
export const NewFileResponse = v.object({
  fileId: v.string(),
  uploadUrl: v.string(),
  uploadHeaders: v.record(v.string(), v.string()),
});

/** The clip a change bringing no text moved on: which one, by `createdAt`, and to what version. */
export const MovedClip = v.object({ createdAt: v.string(), version: v.number() });
export type MovedClip = v.InferOutput<typeof MovedClip>;

/** A confirmed upload, and the clip as its attaching left it. */
export const FileResponse = v.object({ file: ClipFile, clip: MovedClip });

/** A removed file: the clip as removing it left it. */
export const RemovedFileResponse = v.object({ ok: v.literal(true), clip: MovedClip });
