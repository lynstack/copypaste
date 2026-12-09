import { sealedBase64Bytes } from "./clip-limits.ts";
import type { KeyKind } from "./kdf.ts";

/**
 * The secret links an encrypted clip may hold, each a slot of its own, beside at most one
 * passphrase slot. The database holds a clip to both (`insert_key_slots`).
 */
export const MAX_LINK_SLOTS = 8;

/** The slots of each kind a clip's key may hold: one passphrase's, `MAX_LINK_SLOTS` links'. */
export const MAX_SLOTS_OF_KIND: Readonly<Record<KeyKind, number>> = {
  passphrase: 1,
  link: MAX_LINK_SLOTS,
};

/**
 * The most read-only links a clip may hold on any site, and as many write-only links: the ceiling
 * of a site's own `maxReadLinks` and `maxWriteLinks`, which the database holds a clip to as well
 * (`add_clip_link_as_authorized`).
 */
export const MAX_CLIP_LINKS_OF_A_KIND = 8;

/** The most links a clip holds, of both kinds together. */
export const MAX_CLIP_LINKS = 2 * MAX_CLIP_LINKS_OF_A_KIND;

/**
 * The stored length of a 32-byte secret wrapped by AES-GCM, as base64: a slot's root secret and a
 * file's key (`ROOT_SECRET_BYTES` and `FILE_KEY_BYTES` in `@copypaste/crypto`). The database holds
 * both to it (`clip_key_slots_wrapped_root_check`, `clip_files_wrapped_key_check`).
 */
export const WRAPPED_KEY_LENGTH = sealedBase64Bytes(32);

/**
 * The stored length of a link's secret (22 characters, `LINK_SECRET_PATTERN`) sealed by AES-GCM,
 * as base64. The database holds a link slot's to it (`clip_key_slots_sealed_secret_check`).
 */
export const SEALED_LINK_SECRET_LENGTH = sealedBase64Bytes(22);
