import { OPAQUE_MIME } from "@copypaste/core/files";
import * as CORE_LIMITS from "@copypaste/core/limits";
import { fromBase64, toBase64 } from "@copypaste/crypto/base64";
import type * as CipherModule from "@copypaste/crypto/cipher";
import { type ContentItem, contentItemData, fileMetaData } from "@copypaste/crypto/clip-keys";
import { fileOpener, fileSealer } from "@copypaste/crypto/file-cipher";
import type { ClipPayload, SaveClipRequest } from "@copypaste/protocol/api";
import * as v from "valibot";
import type { FileKey } from "./clip-key.ts";
import { ApiError } from "../api/api-error.ts";

/** The cipher a client seals with: `@copypaste/crypto/cipher`'s, or a test's stand-in for it. */
export type Cipher = Pick<
  typeof CipherModule,
  "encryptText" | "decryptText" | "encryptBytes" | "decryptBytes"
>;

/** A clip's key as sealing takes it: the key its items are sealed under, and the id naming it. */
export type SealKey = { key: CryptoKey; keyId: string };

/** What an encrypted file's server-side `name` holds, encrypted: its real name and type. */
const FileMeta = v.object({ name: v.string(), mime: v.string() });
export type FileMeta = v.InferOutput<typeof FileMeta>;

/** A file as an upload sends it: what the server records of it, and the bytes stored. */
export type SealedFile = {
  /**
   * Its `name` (sealed with its type when encrypted), `mime`, the clip key's id and its own key
   * wrapped under the clip's content key (both null: unencrypted).
   */
  meta: { name: string; mime: string; keyId: string | null; wrappedKey: string | null };
  body: Blob;
};

/** Makes one Blob of a file's encrypted bytes as `sealFile` gives them, to upload. */
export type CollectSealed = (sealed: ReadableStream<Uint8Array>) => Promise<Blob>;

/** A clip's text as a save takes it: the string, and the doc it is as Yjs encodes it. */
export type TextToSeal = {
  text: string;
  state: Uint8Array<ArrayBuffer>;
  /** A Yjs snapshot (V2) of the doc, for the other devices: its vector and its deletes. */
  snapshot: Uint8Array;
  /** The clip the text's version is of, by its `createdAt`; null before the doc took any. */
  createdAt: string | null;
};

/** The text as a save sends it, sealed under the clip's key, with the key the server must find. */
export type SealedText = {
  content: string;
  /** Left out when too large to send: the save then clears the stored state. */
  state?: string;
  snapshot?: string;
  expectKeyId: string | null;
  /** Whether it is sealed under a key; not sent, as the server knows it by `expectKeyId`. */
  encrypted: boolean;
};

/** Changes a doc holds beyond a version of the clip, as an append takes them. */
export type ChangesToAppend = {
  /** One Yjs update (V2) of what the doc holds beyond `version`. */
  update: Uint8Array<ArrayBuffer>;
  /** A Yjs snapshot (V2) of the doc, for the other devices. */
  snapshot: Uint8Array;
  /** The server version the doc had merged when they were taken. */
  version: number;
  /** The clip that version is of, by its `createdAt`: an append goes to a clip the doc took. */
  createdAt: string;
};

/** An append's body as `sealAppend` makes it: all but the save's own ids (`saveId`, …). */
export type SealedAppend = {
  update: string;
  /** Left out past `maxSnapshotBytes`: peers then fetch the save. */
  snapshot?: string;
  expectKeyId: string | null;
  baseVersion: number;
  baseCreatedAt: string;
  mustExist: true;
};

/**
 * Changes too large to append, or past the cap of those the clip holds beyond its state
 * (`logFull`): a save of the whole text and state goes instead, folding them in.
 */
export class FoldNeeded extends Error {
  override name = "FoldNeeded";
}

/** Whether an append refused, or not sent, must go as a save of the whole text and state. */
export const needsFold = (err: unknown) =>
  err instanceof FoldNeeded || (err instanceof ApiError && err.code === "logFull");

/** A clip's text as the server holds it, opened under the clip's key. */
export type OpenedText = {
  /** The text of `content`, which saves of the whole text keep and appends leave behind. */
  text: string;
  /** The doc's stored state; null when there is none or it doesn't open (the text is seeded). */
  state: Uint8Array | null;
  /** The stored updates that opened, oldest first; one that doesn't is left for a later state. */
  updates: Uint8Array[];
  /** The content as stored: ciphertext when encrypted, the seed every device grows the doc from. */
  stored: string;
};

/** The caps a save's text, state and snapshot are kept under, in bytes. */
export type SealLimits = {
  /** A state past it is left out: the save clears the stored one. */
  maxStateBytes: number;
  /** A snapshot past it is left out: peers then fetch the save. */
  maxSnapshotBytes: number;
  /** A body past it the server refuses: the save then leaves the state and snapshot out. */
  maxRequestBodyBytes: number;
  /** An append's update past it, sealed, the server refuses: the whole text is saved instead. */
  maxUpdateBytes: number;
};

/** The caps of `@copypaste/core/limits` a seal is kept under, by their names there. */
export type SealCaps = Record<
  | "MAX_CRDT_STATE_BYTES"
  | "MAX_SNAPSHOT_BYTES"
  | "MAX_REQUEST_BODY_BYTES"
  | "MAX_STORED_CRDT_STATE_BYTES",
  number
> &
  Pick<typeof CORE_LIMITS, "maxCrdtStateBytes" | "maxStoredCrdtStateBytes">;

/**
 * What a seal is kept under on a site whose limits are `site`: `caps`, the server's or a test's
 * stand-in for them, its own cap on a clip's state and updates among them. With `site` null (its
 * limits not known yet), the caps of any site, which the server may refuse as `tooLarge`.
 */
export const sealLimitsOf = (
  caps: SealCaps,
  site: Pick<CORE_LIMITS.SiteLimits, "maxTextBytes"> | null,
): SealLimits => ({
  maxStateBytes: Math.min(
    caps.MAX_CRDT_STATE_BYTES,
    site ? caps.maxCrdtStateBytes(site) : Infinity,
  ),
  maxSnapshotBytes: caps.MAX_SNAPSHOT_BYTES,
  maxRequestBodyBytes: caps.MAX_REQUEST_BODY_BYTES,
  maxUpdateBytes: Math.min(
    caps.MAX_STORED_CRDT_STATE_BYTES,
    site ? caps.maxStoredCrdtStateBytes(site) : Infinity,
  ),
});

/** The caps of any site (`@copypaste/core/limits`), for a client that knows no site's limits. */
export const SEAL_LIMITS: SealLimits = sealLimitsOf(CORE_LIMITS, null);

const bodyBytes = (body: object) => new TextEncoder().encode(JSON.stringify(body)).length;

/**
 * How a clip's text, its doc and its files' names are sealed for the server under the clip's key
 * (null: an unencrypted clip, sent as it is), and opened again, with `cipher`, under the limits
 * `limitsNow` gives, asked at each seal of a text or an append, as a site's may change.
 */
export function createSealing(
  cipher: Cipher,
  limitsNow: () => SealLimits | Promise<SealLimits> = () => SEAL_LIMITS,
) {
  /**
   * `bytes`, a clip's `item`, as they go to the server or the channel: base64, encrypted under
   * `under` if any, bound to the item's kind and the key's id (`contentItemData`).
   */
  async function sealBytes(
    under: SealKey | null,
    item: ContentItem,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<string> {
    if (!under) return toBase64(bytes);
    const aad = contentItemData(item, under.keyId);
    return toBase64(await cipher.encryptBytes(under.key, bytes, aad));
  }

  /**
   * The bytes `sealBytes` sealed as `item`. Throws if they don't decode, or don't decrypt under
   * `under` as that item.
   */
  async function openBytes(
    under: SealKey | null,
    item: ContentItem,
    sealed: string,
  ): Promise<Uint8Array> {
    const bytes = fromBase64(sealed);
    if (!under) return bytes;
    const aad = contentItemData(item, under.keyId);
    return new Uint8Array(await cipher.decryptBytes(under.key, bytes, aad));
  }

  /** `text`, a clip's `item`, as `sealBytes` seals it but as text, unchanged with no key. */
  const sealString = (under: SealKey | null, item: ContentItem, text: string) =>
    under ? cipher.encryptText(under.key, text, contentItemData(item, under.keyId)) : text;

  /**
   * A file's bytes as `sealFile` sealed them, opened under its `key` chunk by chunk as `stored`
   * gives them (`fileOpener`). The stream errors under another key, or once `stored` proves
   * changed or cut short: what it gave before then is of the file, but not all of it.
   */
  const openFileStream = (key: CryptoKey, stored: ReadableStream<Uint8Array>) =>
    stored.pipeThrough(fileOpener(cipher, key));

  /**
   * A sealed Yjs snapshot as a save sends it beside its text or update: none past
   * `limits.maxSnapshotBytes`, as then peers fetch the save instead.
   */
  const snapshotWithin = (sealed: string, limits: SealLimits): { snapshot?: string } =>
    sealed.length > limits.maxSnapshotBytes ? {} : { snapshot: sealed };

  /** An encrypted file's name and type, as its server-side `name`, under the file's `key`. */
  const sealFileMeta = (key: CryptoKey, meta: FileMeta) =>
    cipher.encryptText(key, JSON.stringify(meta), fileMetaData());

  /**
   * The file `body`, named `meta`, as an upload sends it, under its own `fileKey` (null: to an
   * unencrypted clip): its name and type sealed into `name` (`sealFileMeta`), recorded as
   * `OPAQUE_MIME`, and its bytes encrypted chunk by chunk (`fileSealer`) as they are read, its
   * key's wrap sent beside them; unencrypted, all of it as it is. `collect` makes the Blob sent of
   * the encrypted bytes: in memory by default, where a browser keeps a large one on disk.
   */
  async function sealFile(
    fileKey: FileKey | null,
    meta: FileMeta,
    body: Blob,
    collect: CollectSealed = (sealed) => new Response(sealed).blob(),
  ): Promise<SealedFile> {
    if (!fileKey) return { meta: { ...meta, keyId: null, wrappedKey: null }, body };
    const { key, keyId, wrapped } = fileKey;
    const sealedMeta = { name: await sealFileMeta(key, meta), mime: OPAQUE_MIME };
    return {
      meta: { ...sealedMeta, keyId, wrappedKey: wrapped },
      body: await collect(body.stream().pipeThrough(fileSealer(cipher, key))),
    };
  }

  /** The metadata `sealFileMeta` sealed; null if `key` can't open it or it isn't metadata. */
  async function openFileMeta(key: CryptoKey, sealed: string): Promise<FileMeta | null> {
    try {
      const text = await cipher.decryptText(key, sealed, fileMetaData());
      return v.parse(FileMeta, JSON.parse(text));
    } catch {
      return null;
    }
  }

  /**
   * `sent` sealed under `under` (null: unencrypted), whatever the clip's key: with its state and
   * snapshot when they fit the limits (`limitsNow`), else without.
   */
  async function sealText(under: SealKey | null, sent: TextToSeal): Promise<SealedText> {
    const limits = await limitsNow();
    const sealed: SealedText = {
      content: await sealString(under, "text", sent.text),
      expectKeyId: under?.keyId ?? null,
      encrypted: !!under,
    };
    if (sent.state.length > limits.maxStateBytes) return sealed;
    const chosen = {
      ...sealed,
      state: await sealBytes(under, "doc", sent.state),
      ...snapshotWithin(await sealBytes(under, "snapshot", Uint8Array.from(sent.snapshot)), limits),
    };
    // Plain text full of characters JSON escapes can take the body past what the server takes.
    const { encrypted: _encrypted, ...sentFields } = chosen;
    const body = {
      ...sentFields,
      baseVersion: Number.MAX_SAFE_INTEGER,
      ...(sent.createdAt === null ? {} : { baseCreatedAt: sent.createdAt }),
      mustExist: true,
    };
    return bodyBytes(body) > limits.maxRequestBodyBytes ? sealed : chosen;
  }

  /**
   * `sent` as an append to a clip sealed under `under` (null: unencrypted) sends it: its update and
   * snapshot sealed, over the version it was taken at, to a clip that must exist. Throws
   * FoldNeeded for an update past the limits' `maxUpdateBytes`.
   */
  async function sealAppend(under: SealKey | null, sent: ChangesToAppend): Promise<SealedAppend> {
    const limits = await limitsNow();
    const update = await sealBytes(under, "doc", sent.update);
    if (update.length > limits.maxUpdateBytes) throw new FoldNeeded();
    return {
      update,
      ...snapshotWithin(await sealBytes(under, "snapshot", Uint8Array.from(sent.snapshot)), limits),
      expectKeyId: under?.keyId ?? null,
      baseVersion: sent.version,
      baseCreatedAt: sent.createdAt,
      mustExist: true,
    } satisfies SaveClipRequest;
  }

  /**
   * `clip`'s text opened under `under` (null: unencrypted), as items of its key: a whole clip's,
   * or one a read-only link's holder reads (`LinkedClip`). Throws if its content doesn't decrypt.
   */
  async function openText(
    clip: Pick<ClipPayload, "content" | "state" | "updates">,
    under: SealKey | null,
  ): Promise<OpenedText> {
    const text = under
      ? await cipher.decryptText(under.key, clip.content, contentItemData("text", under.keyId))
      : clip.content;
    const openDoc = (sealed: string) => openBytes(under, "doc", sealed).catch(() => null);
    const state = clip.state === null ? null : await openDoc(clip.state);
    const opened = await Promise.all(clip.updates.map(openDoc));
    return { text, state, updates: opened.filter((u) => u !== null), stored: clip.content };
  }

  return {
    sealBytes,
    openBytes,
    sealFileMeta,
    openFileMeta,
    sealFile,
    openFileStream,
    sealText,
    sealAppend,
    openText,
  };
}

/** What `createSealing` makes. */
export type Sealing = ReturnType<typeof createSealing>;
