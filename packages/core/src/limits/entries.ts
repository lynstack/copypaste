import { ENCRYPTION_OVERHEAD_BYTES } from "./clip-limits.ts";

/** UTF-8 bytes of one entry a write-only link's holder sends into a clip, before it is sealed. */
export const MAX_ENTRY_BYTES = 64 * 1024;

/**
 * Bytes of an encrypted clip's entry public key: a P-256 point, uncompressed. An entry sealed to
 * it carries its sender's one-time public key of the same size before its ciphertext.
 */
export const ENTRY_PUBLIC_KEY_BYTES = 65;

const base64Length = (bytes: number) => 4 * Math.ceil(bytes / 3);

/**
 * The stored length of an entry public key, as base64. The database holds a clip's to it
 * (`clips_entry_public_key_check`).
 */
export const ENTRY_PUBLIC_KEY_LENGTH = base64Length(ENTRY_PUBLIC_KEY_BYTES);

/**
 * The stored length of the code a write-only link's secret makes of its clip's entry public key
 * (HMAC-SHA-256), as base64. The database holds a link's to it (`clip_links_entry_key_mac_check`).
 */
export const ENTRY_KEY_MAC_LENGTH = base64Length(32);

/**
 * The stored size of the largest entry: base64 of its sender's one-time public key and its
 * ciphertext, more than the largest unsealed one. The database enforces it (`clip_entries_size`).
 */
export const MAX_STORED_ENTRY_BYTES = base64Length(
  ENTRY_PUBLIC_KEY_BYTES + ENCRYPTION_OVERHEAD_BYTES + MAX_ENTRY_BYTES,
);

/**
 * The entries a clip holds until a device holding its name merges them into its text: at most
 * this many, and at most `MAX_PENDING_ENTRY_BYTES` as stored together. Past either, a send is
 * refused (`entriesFull`). The database enforces both (`send_clip_entry_as_authorized`).
 */
export const MAX_PENDING_ENTRIES = 100;
export const MAX_PENDING_ENTRY_BYTES = 1024 * 1024;
