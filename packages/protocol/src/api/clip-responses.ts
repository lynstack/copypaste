import { LINK_KINDS } from "@copypaste/core/access";
import { MAX_CLIP_LINKS } from "@copypaste/core/limits";
import * as v from "valibot";
import { uuid } from "./clip-fields.ts";
import { KeySlot } from "./key-slots.ts";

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
  /**
   * The file's own key wrapped under the clip's content key (`wrapFileKey`), base64, for a file of
   * an encrypted clip; null for an unencrypted clip's.
   */
  wrappedKey: v.nullable(v.string()),
  /** A signed download URL, present only in the reveal (`POST /open`) response. */
  url: v.optional(v.string()),
});
export type ClipFile = v.InferOutput<typeof ClipFile>;

/** A clip without its content, returned when an update didn't need to echo it back. */
export const ClipMeta = v.object({
  slug: v.string(),
  encrypted: v.boolean(),
  /** Names the clip's key, its root secret; null exactly when the clip is unencrypted. */
  keyId: v.nullable(v.string()),
  /**
   * How many entries write-only links' holders sent into the clip that no device merged yet
   * (`GET /api/clip/entries` lists them). Sending one moves no `version`.
   */
  pendingEntries: v.pipe(v.number(), v.integer(), v.minValue(0)),
  /**
   * The slots an encrypted clip opens through, oldest first, each wrapping its key's root secret;
   * empty for an unencrypted clip.
   */
  keySlots: v.array(KeySlot),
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
  /** Names the clip's live-sync channels as they are: a device joins them again when it changes. */
  channel: v.string(),
  /**
   * The clip's read-only and write-only links, oldest first, by id and kind alone: a rekey gives
   * the clip one in place of each (`RekeyClipRequest.links`).
   */
  links: v.pipe(
    v.array(v.object({ linkId: uuid("linkId"), kind: v.picklist(LINK_KINDS) })),
    v.maxLength(MAX_CLIP_LINKS),
  ),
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
  /** The clip's version as sealed, which orders this response among the clip's others. */
  version: v.number(),
  expiresAt: v.nullable(v.string()),
};

/**
 * A burn-after-read clip's seal, returned instead of its content to anyone but its creator until
 * revealed (to one proving the key of an encrypted one; any other gets its `ClipLocked`). It names
 * the clip's version, which orders it among the clip's other responses; an encrypted one its key's
 * id and its slots, as a load of the whole clip does.
 */
export const ClipSealed = v.variant("encrypted", [
  v.object({
    ...ClipSealedFields,
    encrypted: v.literal(true),
    keyId: v.string(),
    keySlots: v.array(KeySlot),
  }),
  v.object({ ...ClipSealedFields, encrypted: v.literal(false), keyId: v.null() }),
]);
export type ClipSealed = v.InferOutput<typeof ClipSealed>;

/**
 * An encrypted clip's locked form, returned instead of it to a request proving none of its key,
 * its creator's too: its key's id and its slots, to open it with, which clip it is and at which
 * version (ordering it among the clip's other responses), but no ciphertext, and not whether it
 * burns after reading.
 */
export const ClipLocked = v.object({
  slug: v.string(),
  locked: v.literal(true),
  createdAt: v.string(),
  version: v.number(),
  expiresAt: v.nullable(v.string()),
  keyId: v.string(),
  keySlots: v.array(KeySlot),
});
export type ClipLocked = v.InferOutput<typeof ClipLocked>;

/** Response of `GET /api/clip`. */
export const ClipGetResponse = v.object({
  clip: v.union([ClipLocked, ClipSealed, ClipPayload]),
});
export type ClipGetResponse = v.InferOutput<typeof ClipGetResponse>;

/** Response of `POST /api/clip/reveal`: `burned` when this reveal deleted the clip. */
export const ClipRevealResponse = v.object({ clip: ClipPayload, burned: v.boolean() });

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

/**
 * `POST /api/clip/key-slots` and `POST /api/clip/key`: the clip as the change of its key left it,
 * at its new version, with its slots and its files' keys.
 */
export const ClipKeyResponse = v.object({ clip: ClipMeta });
export type ClipKeyResponse = v.InferOutput<typeof ClipKeyResponse>;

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
