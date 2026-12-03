import {
  MAX_CLIP_LINKS,
  MAX_LINK_SLOTS,
  MAX_STORED_CRDT_STATE_BYTES,
  WRAPPED_KEY_LENGTH,
} from "@copypaste/core/limits";
import * as v from "valibot";
import {
  base64,
  fixedBase64,
  keyId,
  keyProof,
  positiveInteger,
  SavedSnapshot,
  UUID_RE,
  uuid,
} from "./clip-fields.ts";
import { linkFitsClip, NewClipLink } from "./clip-links.ts";
import { ClipContent } from "./clip-requests.ts";
import { EntryKey } from "./entry-key.ts";
import { KeySlot, KeySlots } from "./key-slots.ts";

/**
 * Body of `POST /api/clip/key-slots`: adds `slot` to an encrypted clip under the key
 * `expectKeyId`, which it wraps; refused with 409 and code "encryption" under another key, or
 * for an unencrypted clip, and "keySlotsFull" once the clip holds a passphrase's slot (for
 * a passphrase's) or `MAX_LINK_SLOTS` links' (for a link's). Its creator's alone, with the key's
 * proof (`changeEncryption`).
 */
export const AddKeySlotRequest = v.object(
  {
    expectKeyId: keyId("expectKeyId must be a valid key id"),
    slot: KeySlot,
  },
  "Send expectKeyId and slot.",
);
export type AddKeySlotRequest = v.InferOutput<typeof AddKeySlotRequest>;

/** Each live file's own key wrapped under the new content key (`wrapFileKey`), by file id. */
const FileKeys = v.record(
  v.pipe(v.string(), v.regex(UUID_RE, "fileKeys must be keyed by file id")),
  fixedBase64("fileKeys", WRAPPED_KEY_LENGTH),
  "fileKeys must map file ids to wrapped keys",
);

/**
 * A clip's new key: its id, its write proof (`writeProof`), its slots, at least one, each of
 * the clip's live files' own key wrapped again under it, by file id (`{}` for none), and its
 * entry key pair, made new with it. They come together, or the clip's encryption is turned off.
 */
const NewClipKey = v.object(
  {
    keyId: keyId("key.keyId must be a valid key id"),
    keyProof: keyProof("key.keyProof"),
    keySlots: KeySlots,
    fileKeys: FileKeys,
    entryKey: EntryKey,
  },
  "key must be the new key, or null",
);

/**
 * Body of `POST /api/clip/key`: gives the clip at `baseVersion`, under the key `expectKeyId` (null:
 * unencrypted) with the slots `expectSlotIds` (the ones the new key's slots were decided from; none
 * for an unencrypted clip), a new key (`key`; null turns encryption off), and its whole text sealed
 * under it (`content`, `state`, `snapshot`, `saveId`, as a whole save sends them), and a new link
 * in place of each of its links (`links`: of each one's kind, for each the clip holds at
 * `baseVersion`, in the new key's form: `linkFitsClip`), so no link shared before opens it after.
 * Refused with 409 and code "encryption" under another key; "stale" once the clip is past
 * `baseVersion` (a rekey takes the whole text: the device loads the clip and sends it again);
 * "slotsChanged" once a slot was added or revoked (the device decides again what to keep);
 * "linksChanged" unless `links` replaces exactly the kinds of link the clip holds (the device loads
 * it and sends them again); "filesChanged" unless `key.fileKeys` names exactly the clip's live
 * files; "entriesPending" while the clip holds entries sent into it (the device merges or drops
 * them, then sends the rekey again); "filesBlockEncryption" when the clip has live files and the
 * body turns its encryption off, or on for an unencrypted clip. Its creator's alone, with the
 * current key's proof when the clip is encrypted (`changeEncryption`).
 */
export const RekeyClipRequest = v.pipe(
  v.object(
    {
      baseVersion: positiveInteger("baseVersion must be a positive integer"),
      expectKeyId: v.nullable(keyId("expectKeyId must be a valid key id or null")),
      expectSlotIds: v.pipe(
        v.array(uuid("expectSlotIds must be slot ids"), "expectSlotIds must be slot ids"),
        v.maxLength(1 + MAX_LINK_SLOTS, "expectSlotIds names more slots than a clip holds"),
      ),
      key: v.nullable(NewClipKey),
      content: ClipContent,
      state: v.optional(base64("state", MAX_STORED_CRDT_STATE_BYTES)),
      snapshot: v.optional(SavedSnapshot),
      saveId: uuid("saveId must be a UUID"),
      links: v.pipe(
        v.array(NewClipLink, "links must be the clip's new links"),
        v.maxLength(MAX_CLIP_LINKS, "links names more links than a clip holds"),
        v.check(
          (links) => new Set(links.map((l) => l.linkId)).size === links.length,
          "links must name each link id once",
        ),
      ),
    },
    "Send the new key, the whole text and the new links.",
  ),
  v.check(
    (body) => body.links.every((link) => linkFitsClip(body.key !== null, link)),
    "Each new link takes the new key's form",
  ),
  // A write proof changes only with its key's id (`clips_write_proof_moves_with_key`).
  v.check(
    (body) => body.key === null || body.key.keyId !== body.expectKeyId,
    "A new key takes a new key id",
  ),
  v.check(
    (body) => body.snapshot === undefined || body.state !== undefined,
    "snapshot is sent only with state",
  ),
  v.check(
    (body) => body.expectKeyId !== null || body.expectSlotIds.length === 0,
    "A plain clip has no slots",
  ),
);
export type RekeyClipRequest = v.InferOutput<typeof RekeyClipRequest>;
