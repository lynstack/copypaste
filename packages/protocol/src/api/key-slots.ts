import {
  KDF_ITERATIONS,
  KEY_KINDS,
  MAX_LINK_SLOTS,
  MAX_SLOTS_OF_KIND,
  SEALED_LINK_SECRET_LENGTH,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import * as v from "valibot";
import { fixedBase64, KDF_ITERATIONS_INVALID, uuid } from "./clip-fields.ts";

/** A slot's salt: 16 random bytes, base64 with its padding, as the database holds it. */
const SALT_RE = /^[A-Za-z0-9+/]{22}==$/;

const SlotFields = {
  /** The slot's own id, a lower-case UUID its device makes. */
  slotId: uuid("slotId must be a UUID"),
  /** What the slot's key is derived with, by PBKDF2 or HKDF (`@copypaste/crypto/clip-keys`). */
  salt: v.pipe(
    v.string("salt must be 16 bytes of base64"),
    v.regex(SALT_RE, "salt must be 16 bytes of base64"),
  ),
  /** The clip key's root secret sealed under the slot's key (`wrapRootSecret`), base64. */
  wrappedRoot: fixedBase64("wrappedRoot", WRAPPED_KEY_LENGTH),
};

/**
 * One way to open an encrypted clip, as a device sends it and the server returns it: a
 * passphrase's slot, its key made at `KDF_ITERATIONS`, or a secret link's, with the link's secret
 * sealed under the clip key's links' secrets key (`sealLinkSecret`), so a device holding the root
 * secret can give the link again. The server sees no passphrase, root secret nor link secret.
 */
export const KeySlot = v.variant(
  "kind",
  [
    v.object({
      ...SlotFields,
      kind: v.literal("passphrase"),
      kdfIterations: v.pipe(
        v.number(KDF_ITERATIONS_INVALID),
        v.check((n) => n === KDF_ITERATIONS, KDF_ITERATIONS_INVALID),
      ),
      sealedSecret: v.null("sealedSecret is sent with a link's slot alone"),
    }),
    v.object({
      ...SlotFields,
      kind: v.literal("link"),
      kdfIterations: v.null("kdfIterations is sent with a passphrase's slot alone"),
      sealedSecret: fixedBase64("sealedSecret", SEALED_LINK_SECRET_LENGTH),
    }),
  ],
  "kind must be passphrase or link",
);
export type KeySlot = v.InferOutput<typeof KeySlot>;

const SLOTS_INVALID = `keySlots must hold one passphrase slot at most and ${MAX_LINK_SLOTS} link slots at most`;

/**
 * Every slot of a clip's new key, as the database takes them (`insert_key_slots`): one at least,
 * a passphrase's at most once, `MAX_LINK_SLOTS` links' at most, each slot id once.
 */
export const KeySlots = v.pipe(
  v.array(KeySlot, "keySlots must be a list of slots"),
  v.minLength(1, "keySlots must hold a slot"),
  v.check(
    (slots) =>
      KEY_KINDS.every(
        (kind) => slots.filter((s) => s.kind === kind).length <= MAX_SLOTS_OF_KIND[kind],
      ),
    SLOTS_INVALID,
  ),
  v.check(
    (slots) => new Set(slots.map((s) => s.slotId)).size === slots.length,
    "keySlots must name each slot id once",
  ),
);
