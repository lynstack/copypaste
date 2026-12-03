// The values and types the change cases are made of, shared by the tables of each.
import type { RefusalCode } from "@copypaste/core/refusals";
import { SAVE_CASE } from "./save-case-parts.ts";

/** The clip a change case finds under the name, and whether its requester created it. */
export type ChangeCaseClip = {
  owner: boolean;
  burnAfterRead?: boolean;
  /** Kept while in use: no `expiresAt`. */
  keptWhileUsed?: boolean;
  expiryVersion?: number;
  /** Files attached: the first has `CHANGE_CASE.fileId`. */
  files?: number;
  /**
   * Encrypted under this key id, its slots and write proof `SAVE_CASE`'s; unencrypted without one.
   */
  keyId?: string;
  /** The requester sends the write proof of the clip's key (`SAVE_CASE.keyProof`). */
  provesKey?: boolean;
};

/** A change of a clip that exists, as the page's API client sends it. */
export type ClipChange =
  | { kind: "extend"; minutes: number; baseExpiryVersion: number }
  /** `ttlMinutes`: the lifetime from now, null to keep the clip while in use. */
  | { kind: "setLifetime"; ttlMinutes: number | null; baseExpiryVersion: number }
  | { kind: "delete" }
  /**
   * `expectKeyId`: the key the reader checked its passphrase against, null for an unencrypted clip.
   */
  | { kind: "reveal"; expectKeyId: string | null }
  | { kind: "removeFile"; fileId: string };

/**
 * What the server returns: the change made, a reveal that burned the clip, or a refusal by its
 * code.
 */
export type ChangeCaseOutcome = "done" | "burned" | RefusalCode;

export type ChangeCase = {
  when: string;
  clip: ChangeCaseClip | null;
  change: ClipChange;
  /** The clip the change names, by its `createdAt`: the one under the name unless "replaced". */
  names?: "replaced";
  outcome: ChangeCaseOutcome;
};

/** The values a case names: the clip's own (`SAVE_CASE`), and its files'. */
export const CHANGE_CASE = {
  ...SAVE_CASE,
  fileId: "22222222-2222-4222-8222-222222222222",
  otherFileId: "44444444-4444-4444-8444-444444444444",
} as const;

/** Time added, over the expiry as first set. */
export const extend = { kind: "extend", minutes: 60, baseExpiryVersion: 0 } as const;
/** The clip kept while in use, over the expiry as first set. */
export const keep = { kind: "setLifetime", ttlMinutes: null, baseExpiryVersion: 0 } as const;
/** A lifetime `TEST_SITE_LIMITS` offers. */
export const halfHour = { ...keep, ttlMinutes: 30 } as const;
/** The removal of the clip's first file. */
export const remove = { kind: "removeFile", fileId: CHANGE_CASE.fileId } as const;
