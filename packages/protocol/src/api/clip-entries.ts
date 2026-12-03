import {
  ENTRY_KEY_MAC_LENGTH,
  MAX_ENTRY_BYTES,
  MAX_PENDING_ENTRIES,
  MAX_STORED_ENTRY_BYTES,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import { isStorableText, textBytes } from "@copypaste/core/text-size";
import * as v from "valibot";
import { base64, fixedBase64, keyId, positiveInteger } from "./clip-fields.ts";
import { ClipLinks } from "./clip-links.ts";
import { entryPublicKey } from "./entry-key.ts";

/**
 * What a write-only link's holder is told of the clip it sends into
 * (`GET /api/clip/by-link/inbox`): nothing but how to seal what it sends. For an encrypted clip,
 * its key's id, its entry public key and the link's own code of that key (`entryKeyMac`), which
 * the holder checks the key against before it seals to it; nulls for an unencrypted clip, which
 * takes an entry as written. Never the clip's name, text, files, settings or expiry.
 */
export const ClipInbox = v.object({
  keyId: v.nullable(keyId("keyId must be a valid key id or null")),
  entryPublicKey: v.nullable(entryPublicKey("entryPublicKey")),
  entryKeyMac: v.nullable(fixedBase64("entryKeyMac", ENTRY_KEY_MAC_LENGTH)),
});
export type ClipInbox = v.InferOutput<typeof ClipInbox>;

/** Response to `GET /api/clip/by-link/inbox`. */
export const ClipInboxResponse = v.object({ inbox: ClipInbox });
export type ClipInboxResponse = v.InferOutput<typeof ClipInboxResponse>;

const ENTRY_AS_WRITTEN = `entry must be text of 1 to ${MAX_ENTRY_BYTES} bytes, or one sealed`;

/** An entry sealed to a clip's entry public key (`sealEntry`), base64. */
const SealedEntry = base64("entry", MAX_STORED_ENTRY_BYTES);

/** Whether `entry` is in the form sent under `keyId`: as written under none, else sealed. */
function entryFitsKey({ keyId: under, entry }: { keyId: string | null; entry: string }) {
  if (under !== null) return v.is(SealedEntry, entry);
  return textBytes(entry) <= MAX_ENTRY_BYTES && isStorableText(entry);
}

/**
 * Body of `POST /api/clip/by-link/entries`: sends `entry` into the clip a write-only link names
 * (`CLIP_LINK_HEADER`), as written for an unencrypted clip (`keyId` null; at most
 * `MAX_ENTRY_BYTES` of UTF-8), or sealed to the entry public key of the clip key `keyId`
 * (`sealEntry`). Refused with 409 and code "encryption" once the clip is under another key, or
 * none; "entriesFull" while the clip holds `MAX_PENDING_ENTRIES` entries, or
 * `MAX_PENDING_ENTRY_BYTES` of them, unmerged. It requires an `Idempotency-Key` (400 without one):
 * a retry sends the entry once.
 */
export const SendEntryRequest = v.pipe(
  v.object(
    {
      keyId: v.nullable(keyId("keyId must be a valid key id or null")),
      entry: v.pipe(v.string(ENTRY_AS_WRITTEN), v.minLength(1, ENTRY_AS_WRITTEN)),
    },
    "Send keyId and entry.",
  ),
  v.check(entryFitsKey, ENTRY_AS_WRITTEN),
);
export type SendEntryRequest = v.InferOutput<typeof SendEntryRequest>;

/**
 * Response to `POST /api/clip/by-link/entries`: the entry was taken. Nothing of the clip: its
 * sender learns neither its version nor what else it holds.
 */
export const SendEntryResponse = v.object({ sent: v.literal(true) });
export type SendEntryResponse = v.InferOutput<typeof SendEntryResponse>;

/**
 * An entry a clip holds unmerged: its place in the order sent (`seq`), and its text as written
 * (`keyId` null), or sealed to the entry public key of the clip key `keyId`.
 */
export const ClipEntry = v.object({
  seq: positiveInteger("seq must be a positive integer"),
  keyId: v.nullable(v.string()),
  entry: v.string(),
});
export type ClipEntry = v.InferOutput<typeof ClipEntry>;

/**
 * Response to `GET /api/clip/entries`, to one that may edit the clip: its unmerged entries, oldest
 * first, an encrypted clip's entry key pair, the private key wrapped by its content key
 * (`unwrapEntryPrivateKey`), which opens the entries sealed to the key `entryKey.keyId`, and the
 * links the clip held as the entries were read (`links`), their secrets as it keeps them.
 */
export const ClipEntriesResponse = v.object({
  entryKey: v.nullable(
    v.object({
      keyId: v.string(),
      publicKey: entryPublicKey("entryKey.publicKey"),
      wrappedPrivateKey: fixedBase64("entryKey.wrappedPrivateKey", WRAPPED_KEY_LENGTH),
    }),
  ),
  entries: v.pipe(v.array(ClipEntry), v.maxLength(MAX_PENDING_ENTRIES)),
  links: ClipLinks,
});
export type ClipEntriesResponse = v.InferOutput<typeof ClipEntriesResponse>;

const COUNT = `count must be a whole number from 1 to ${MAX_PENDING_ENTRIES}`;

/**
 * The entries a device read and merges or drops: those up to `through` (the last one's `seq`),
 * `count` of them. Refused with 409 and code "entriesChanged" once another request took any of
 * them: the device reads the clip's entries again.
 */
export const TakenEntries = v.object(
  {
    through: positiveInteger("through must be an entry's seq"),
    count: v.pipe(
      v.number(COUNT),
      v.integer(COUNT),
      v.minValue(1, COUNT),
      v.maxValue(MAX_PENDING_ENTRIES, COUNT),
    ),
  },
  "entries must name the entries taken: through and count",
);
export type TakenEntries = v.InferOutput<typeof TakenEntries>;

/**
 * The query parameters of `DELETE /api/clip/entries`, which drops the entries they name
 * (`TakenEntries`) unmerged, for one that may edit the clip.
 */
export const DROP_ENTRIES_PARAMS = { through: "through", count: "count" } as const;

/** Response to `DELETE /api/clip/entries`: how many entries the clip still holds. */
export const DropEntriesResponse = v.object({
  pendingEntries: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
export type DropEntriesResponse = v.InferOutput<typeof DropEntriesResponse>;
