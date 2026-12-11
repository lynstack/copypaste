// The values, bodies and types the save cases are made of, shared by the tables of each.
import {
  ENTRY_KEY_MAC_LENGTH,
  ENTRY_PUBLIC_KEY_LENGTH,
  KDF_ITERATIONS,
  SEALED_LINK_SECRET_LENGTH,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import type { RefusalCode } from "@copypaste/core/refusals";
import type * as v from "valibot";
import type { KeySlot, SaveClipRequest } from "../src/api/index.ts";

/** The clip a save case finds under the name, and whether its requester created it. */
export type SaveCaseClip = {
  version: number;
  owner: boolean;
  burnAfterRead?: boolean;
  burnVersion?: number;
  /**
   * Encrypted under `SAVE_CASE.keyId`: its slots `PASSPHRASE_SLOT` and `LINK_SLOT`, its write
   * proof's hash `SAVE_CASE.keyProof`'s.
   */
  encrypted?: boolean;
  /** The requester sends the write proof of the clip's key (`SAVE_CASE.keyProof`). */
  provesKey?: boolean;
  /** Files attached, pending ones included. */
  files?: number;
};

/** The values a case's body names: the clip's own, and another clip's or key's. */
export const SAVE_CASE = {
  createdAt: "2026-01-01T00:00:00.000Z",
  otherCreatedAt: "2025-12-30T00:00:00.000Z",
  keyId: "c2FsdHNhbHRzYWx0c2FsdA==",
  newKeyId: "bmV3c2FsdG5ld3NhbHRuZQ==",
  saveId: "33333333-3333-4333-8333-333333333333",
  /** A write proof as `writeProof` makes one: 32 bytes, base64url. */
  keyProof: "cHJvb2Zwcm9vZnByb29mcHJvb2Zwcm9vZnByb29mcHI",
  /** Another key's write proof. */
  otherKeyProof: "b3RoZXJvdGhlcm90aGVyb3RoZXJvdGhlcm90aGVyb3Q",
  /** A 32-byte key wrapped by AES-GCM, as base64: a slot's root secret, a file's key. */
  wrappedKey: "A".repeat(WRAPPED_KEY_LENGTH),
  /** An entry key pair as a device sends one with a key (`EntryKey`). */
  entryKey: {
    publicKey: `${"P".repeat(ENTRY_PUBLIC_KEY_LENGTH - 1)}=`,
    wrappedPrivateKey: "A".repeat(WRAPPED_KEY_LENGTH),
  },
  /** A write-only link's code of an entry public key (`entryKeyMac`). */
  entryKeyMac: `${"M".repeat(ENTRY_KEY_MAC_LENGTH - 1)}=`,
} as const;

/** A passphrase's slot as a device sends it (`KeySlot`). */
export const PASSPHRASE_SLOT = {
  slotId: "aaaaaaaa-5555-4555-8555-555555555555",
  kind: "passphrase",
  salt: "c2xvdHNhbHRzbG90c2FsdA==",
  kdfIterations: KDF_ITERATIONS,
  wrappedRoot: SAVE_CASE.wrappedKey,
  sealedSecret: null,
} as const satisfies KeySlot;

/** A secret link's slot as a device sends it (`KeySlot`). */
export const LINK_SLOT = {
  slotId: "66666666-6666-4666-8666-666666666666",
  kind: "link",
  salt: "bGlua3NhbHRsaW5rc2FsdA==",
  kdfIterations: null,
  wrappedRoot: SAVE_CASE.wrappedKey,
  sealedSecret: `${"B".repeat(SEALED_LINK_SECRET_LENGTH - 1)}=`,
} as const satisfies KeySlot;

/** What the server returns: the save taken, a refusal by its code, or a body it can't take. */
export type SaveCaseOutcome = "saved" | "invalid" | RefusalCode;

export type SaveCase = {
  when: string;
  clip: SaveCaseClip | null;
  /** As the route reads it, before its checks between fields: some cases send one they refuse. */
  body: v.InferInput<typeof SaveClipRequest>;
  /**
   * The site as the save finds it: its database as large as it may get (`databaseFull`), or the
   * requester's address past its day of what clips store (`addressSpent`) or of saves of whole
   * texts (`addressRewroteItsDay`). None by default.
   */
  site?: { databaseFull?: boolean; addressSpent?: boolean; addressRewroteItsDay?: boolean };
  outcome: SaveCaseOutcome;
};

const { createdAt, newKeyId, saveId } = SAVE_CASE;
/** A text save typed on the clip at version 3, under no key. */
export const text = {
  content: "x",
  baseVersion: 3,
  baseCreatedAt: createdAt,
  mustExist: true,
  expectKeyId: null,
  saveId,
} as const;
/** Burn-after-read turned on, by a save to the clip at its first setting. */
export const turnBurnOn = {
  burnAfterRead: true,
  mustExist: true,
  baseCreatedAt: createdAt,
  baseBurnVersion: 0,
} as const;
/**
 * Encryption turned on under a new key, with the text, over version 3, as a save: which only a
 * rekey makes (`RekeyClipRequest`), with its slots and its files' keys.
 */
export const turnEncryptionOn = {
  content: "enc",
  encrypted: true,
  keyId: newKeyId,
  baseVersion: 3,
  baseCreatedAt: createdAt,
  mustExist: true,
} as const;
/** Each requester of an encrypted clip, as the cases on one name them. */
export const SLOTS_REQUESTERS = {
  "a stranger": { owner: false },
  "a stranger with the key": { owner: false, provesKey: true },
  "the creator": { owner: true },
  "the creator with the key": { owner: true, provesKey: true },
} as const;
export type SlotsRequester = keyof typeof SLOTS_REQUESTERS;
