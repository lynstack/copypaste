import { OPAQUE_MIME } from "@copypaste/core/files";
import * as CORE_LIMITS from "@copypaste/core/limits";
import { fromBase64, toBase64 } from "@copypaste/crypto/base64";
import type * as CipherModule from "@copypaste/crypto/cipher";
import type * as LinkKeyModule from "@copypaste/crypto/link-key";
import type { ClipPayload, SaveClipRequest } from "@copypaste/protocol/api";
import * as v from "valibot";
import { newClipRequester } from "./new-clip.ts";
import { ApiError } from "../api/api-error.ts";

/** The cipher a client seals with: `@copypaste/crypto/cipher`'s, or a test's stand-in for it. */
export type Cipher = Pick<
  typeof CipherModule,
  "encryptText" | "decryptText" | "encryptBytes" | "decryptBytes" | "deriveKey" | "newSalt"
> &
  Pick<typeof LinkKeyModule, "importLinkKey">;

/** What an encrypted file's server-side `name` holds, encrypted: its real name and type. */
const FileMeta = v.object({ name: v.string(), mime: v.string() });
export type FileMeta = v.InferOutput<typeof FileMeta>;

/** A file as an upload sends it: what the server records of it, and the bytes stored. */
export type SealedFile = {
  /** Its `name` (sealed with its type when encrypted), `mime` and the key's salt (null: plain). */
  meta: { name: string; mime: string; salt: string | null };
  body: Blob;
};

/** A clip's text as a save takes it: the words, and the doc they are as Yjs encodes it. */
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
  expectSalt: string | null;
  /** Whether it is sealed under a key; not sent, as the server knows it by `expectSalt`. */
  encrypted: boolean;
  /** The key check (`sealKeyCheck`) under the same key, when asked for and there is a key. */
  keyCheck?: string;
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
  expectSalt: string | null;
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
  /** The words of `content`, which saves of the whole text keep and appends leave behind. */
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
>;

/** `caps` as `createSealing` takes them: the server's, or a test's stand-in for them. */
export const sealLimitsOf = (caps: SealCaps): SealLimits => ({
  maxStateBytes: caps.MAX_CRDT_STATE_BYTES,
  maxSnapshotBytes: caps.MAX_SNAPSHOT_BYTES,
  maxRequestBodyBytes: caps.MAX_REQUEST_BODY_BYTES,
  maxUpdateBytes: caps.MAX_STORED_CRDT_STATE_BYTES,
});

/** The server's caps (`@copypaste/core/limits`). */
export const SEAL_LIMITS: SealLimits = sealLimitsOf(CORE_LIMITS);

/** What a key check seals: no secret, only a text a key either opens or doesn't. */
const KEY_CHECK_TEXT = "copypaste key check";

const bodyBytes = (body: object) => new TextEncoder().encode(JSON.stringify(body)).length;

/**
 * How a clip's text, its doc and its files' names are sealed for the server under the clip's key
 * (null: a plain clip, sent as it is), and opened again, with `cipher`, under `limits`.
 */
export function createSealing(cipher: Cipher, limits: SealLimits = SEAL_LIMITS) {
  /** `bytes` as they go to the server or the channel: base64, encrypted under `key` if any. */
  async function sealBytes(key: CryptoKey | null, bytes: Uint8Array<ArrayBuffer>) {
    return toBase64(key ? await cipher.encryptBytes(key, bytes) : bytes);
  }

  /** The bytes `sealBytes` sealed. Throws if they don't decode or decrypt under `key`. */
  async function openBytes(key: CryptoKey | null, sealed: string): Promise<Uint8Array> {
    const bytes = fromBase64(sealed);
    return key ? new Uint8Array(await cipher.decryptBytes(key, bytes)) : bytes;
  }

  /**
   * A sealed Yjs snapshot as a save sends it beside its text or update: none past
   * `limits.maxSnapshotBytes`, as then peers fetch the save instead.
   */
  const snapshotWithin = (sealed: string): { snapshot?: string } =>
    sealed.length > limits.maxSnapshotBytes ? {} : { snapshot: sealed };

  /**
   * The key check an encrypted clip keeps (`keyCheck`), sealed under `key`: a device opens it
   * (`opensKeyCheck`) to tell a passphrase is right without the clip's text.
   */
  const sealKeyCheck = (key: CryptoKey) => sealBytes(key, new TextEncoder().encode(KEY_CHECK_TEXT));

  /** Whether `check`, as `sealKeyCheck` made it, opens under `key`: false for any other key. */
  async function opensKeyCheck(key: CryptoKey, check: string): Promise<boolean> {
    try {
      return new TextDecoder().decode(await openBytes(key, check)) === KEY_CHECK_TEXT;
    } catch {
      return false;
    }
  }

  /** An encrypted file's name and type, as its server-side `name`. */
  const sealFileMeta = (key: CryptoKey, meta: FileMeta) =>
    cipher.encryptText(key, JSON.stringify(meta));

  /**
   * The file `body`, named `meta`, as an upload to a clip sealed under `key` (null: plain), whose
   * salt is `salt`, sends it: under a key, its name and type sealed into `name` (`sealFileMeta`),
   * recorded as `OPAQUE_MIME`, and its bytes encrypted; else all of it as it is.
   */
  async function sealFile(
    key: CryptoKey | null,
    salt: string | null,
    meta: FileMeta,
    body: Blob,
  ): Promise<SealedFile> {
    if (!key) return { meta: { ...meta, salt: null }, body };
    return {
      meta: { name: await sealFileMeta(key, meta), mime: OPAQUE_MIME, salt },
      body: new Blob([await cipher.encryptBytes(key, await body.arrayBuffer())]),
    };
  }

  /** The metadata `sealFileMeta` sealed; null if `key` can't open it or it isn't metadata. */
  async function openFileMeta(key: CryptoKey, sealed: string): Promise<FileMeta | null> {
    try {
      return v.parse(FileMeta, JSON.parse(await cipher.decryptText(key, sealed)));
    } catch {
      return null;
    }
  }

  /**
   * `sent` sealed under `key` (null: plain), whose salt is `salt`, whatever the clip's key: with
   * its state and snapshot when they fit `limits`, else without; with `keyCheck`, the key check
   * a body that sets the key (a create, a key changed) must bring.
   */
  async function sealText(
    key: CryptoKey | null,
    salt: string | null,
    sent: TextToSeal,
    { keyCheck = false }: { keyCheck?: boolean } = {},
  ): Promise<SealedText> {
    const sealed: SealedText = {
      content: key ? await cipher.encryptText(key, sent.text) : sent.text,
      expectSalt: salt,
      encrypted: !!key,
      ...(key && keyCheck ? { keyCheck: await sealKeyCheck(key) } : {}),
    };
    if (sent.state.length > limits.maxStateBytes) return sealed;
    const chosen = {
      ...sealed,
      state: await sealBytes(key, sent.state),
      ...snapshotWithin(await sealBytes(key, Uint8Array.from(sent.snapshot))),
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
   * `sent` as an append to a clip sealed under `key` (null: plain), whose salt is `salt`, sends
   * it: its update and snapshot sealed, over the version it was taken at, to a clip that must
   * exist. Throws FoldNeeded for an update past `limits.maxUpdateBytes`.
   */
  async function sealAppend(
    key: CryptoKey | null,
    salt: string | null,
    sent: ChangesToAppend,
  ): Promise<SealedAppend> {
    const update = await sealBytes(key, sent.update);
    if (update.length > limits.maxUpdateBytes) throw new FoldNeeded();
    return {
      update,
      ...snapshotWithin(await sealBytes(key, Uint8Array.from(sent.snapshot))),
      expectSalt: salt,
      baseVersion: sent.version,
      baseCreatedAt: sent.createdAt,
      mustExist: true,
    } satisfies SaveClipRequest;
  }

  /** `clip`'s text opened under `key` (null: plain). Throws if its content doesn't decrypt. */
  async function openText(clip: ClipPayload, key: CryptoKey | null): Promise<OpenedText> {
    const text = key ? await cipher.decryptText(key, clip.content) : clip.content;
    const state = clip.state === null ? null : await openBytes(key, clip.state).catch(() => null);
    const opened = await Promise.all(clip.updates.map((u) => openBytes(key, u).catch(() => null)));
    return { text, state, updates: opened.filter((u) => u !== null), stored: clip.content };
  }

  return {
    sealBytes,
    openBytes,
    sealKeyCheck,
    opensKeyCheck,
    snapshotWithin,
    sealFileMeta,
    openFileMeta,
    sealFile,
    sealText,
    sealAppend,
    openText,
    newClipRequest: newClipRequester(cipher, sealKeyCheck),
  };
}

/** What `createSealing` makes. */
export type Sealing = ReturnType<typeof createSealing>;
