import { MAX_LINK_SLOTS } from "@copypaste/core/limits";

/**
 * The clip a key write finds: unencrypted ("plain"), or encrypted under the clip's key, its slots
 * of each kind (one passphrase's by default, for an encrypted one), its read-only links (none by
 * default), its live files, all pending, and its version, 1 unless it moved on.
 */
export type KeyWriteClip = {
  keyed: "plain" | "encrypted";
  expired?: boolean;
  passphraseSlot?: boolean;
  linkSlots?: number;
  readLinks?: number;
  files?: number;
  movedOn?: boolean;
};

/**
 * What a write was authorized against, beside the clip: its burn-after-read as read (changed
 * since when "changed"), and the key it names, the clip's own (none for an unencrypted clip),
 * another, or none.
 */
type Authorized = { burnChanged?: boolean; expects?: "clip's" | "other" | "none" };

/**
 * Adding a slot (`add_key_slot_as_authorized`): of a kind, its id new or one the clip has; a copy
 * of a request that committed already (`record`: "kept", the clip holds its record), or a request
 * whose key a record holds that isn't its: another clip's, or one expired.
 */
export type AddSlotCase = {
  when: string;
  clip: KeyWriteClip | null;
  add: Authorized & {
    kind: "passphrase" | "link";
    idTaken?: boolean;
    record?: "kept" | "anotherClip" | "expired";
  };
  outcome: "ok" | "gone" | "changed" | "replayed" | "encryption" | "slotTaken" | "full";
};

/**
 * A rekey (`rekey_clip_as_authorized`): to a new key or none (unencrypted, "plain"), over the
 * clip's version or an older one, naming the clip's slots, one fewer (one added since) or one more
 * (one revoked since), giving a new read-only link in place of each of the clip's, one fewer (one
 * given since) or one more (one turned off since), its file keys naming the live files, none of
 * them, or one more.
 */
export type RekeyCase = {
  when: string;
  clip: KeyWriteClip | null;
  rekey: Authorized & {
    to: "key" | "plain";
    olderVersion?: boolean;
    slots?: "clip's" | "fewer" | "extra";
    links?: "clip's" | "fewer" | "extra";
    fileKeys?: "live" | "none" | "extra";
  };
  /** "filesBlockEncryption": the trigger's refusal (PT409), raised in place of a result. */
  outcome:
    | "ok"
    | "gone"
    | "changed"
    | "encryption"
    | "stale"
    | "slotsChanged"
    | "linksChanged"
    | "filesChanged"
    | "filesBlockEncryption";
};

const encrypted = { keyed: "encrypted" } as const;
const link = { kind: "link" } as const;

/**
 * Adding a slot and what `add_key_slot_as_authorized` returns for each, in the order it checks
 * them: the clip live, its burn-after-read, the request's own record, its key, the slot's id, the
 * room. The SQL tests and the route tests' double (`test/key-doubles.ts`) both run every case.
 */
export const ADD_SLOT_CASES: readonly AddSlotCase[] = [
  { when: "a link's slot under the clip's key", clip: encrypted, add: link, outcome: "ok" },
  {
    when: "a passphrase's slot to a clip of links' alone",
    clip: { ...encrypted, passphraseSlot: false, linkSlots: 1 },
    add: { kind: "passphrase" },
    outcome: "ok",
  },
  { when: "no clip", clip: null, add: link, outcome: "gone" },
  { when: "a clip expired", clip: { ...encrypted, expired: true }, add: link, outcome: "gone" },
  {
    when: "burn-after-read changed",
    clip: encrypted,
    add: { ...link, burnChanged: true },
    outcome: "changed",
  },
  {
    // A copy of a request that committed is told "replayed", whatever it would meet now.
    when: "a copy of a request carried out, the clip under another key since",
    clip: encrypted,
    add: { ...link, record: "kept", expects: "other" },
    outcome: "replayed",
  },
  {
    when: "burn-after-read changed, a copy of a request carried out",
    clip: encrypted,
    add: { ...link, record: "kept", burnChanged: true },
    outcome: "changed",
  },
  {
    // Not this request's: carried out as any other.
    when: "its key's record, another clip's",
    clip: encrypted,
    add: { ...link, record: "anotherClip" },
    outcome: "ok",
  },
  {
    when: "its key's record, expired",
    clip: encrypted,
    add: { ...link, record: "expired" },
    outcome: "ok",
  },
  {
    when: "a slot id the clip has, its key's record expired",
    clip: encrypted,
    add: { ...link, record: "expired", idTaken: true },
    outcome: "slotTaken",
  },
  {
    when: "another key",
    clip: encrypted,
    add: { ...link, expects: "other" },
    outcome: "encryption",
  },
  {
    when: "a plain clip",
    clip: { keyed: "plain" },
    add: { ...link, expects: "none" },
    outcome: "encryption",
  },
  {
    when: "a slot id the clip has",
    clip: encrypted,
    add: { ...link, idTaken: true },
    outcome: "slotTaken",
  },
  {
    when: "a slot id the clip has, under another key",
    clip: encrypted,
    add: { ...link, idTaken: true, expects: "other" },
    outcome: "encryption",
  },
  {
    when: "a second passphrase's slot",
    clip: encrypted,
    add: { kind: "passphrase" },
    outcome: "full",
  },
  {
    when: `a link's slot past ${MAX_LINK_SLOTS}`,
    clip: { ...encrypted, linkSlots: MAX_LINK_SLOTS },
    add: link,
    outcome: "full",
  },
  {
    when: "a slot id the clip has, of a kind with no room",
    clip: encrypted,
    add: { kind: "passphrase", idTaken: true },
    outcome: "slotTaken",
  },
];

const toKey = { to: "key" } as const;

/**
 * Rekeys and what `rekey_clip_as_authorized` returns for each, in the order it checks them: the
 * clip live, its burn-after-read, its key, its slots, its version, its links, its live files; then
 * the encryption trigger. The SQL tests and the route tests' double (`test/key-doubles.ts`) both
 * run every case.
 */
export const REKEY_CASES: readonly RekeyCase[] = [
  { when: "an encrypted clip given another key", clip: encrypted, rekey: toKey, outcome: "ok" },
  {
    when: "an encrypted clip with files, each file's key wrapped again",
    clip: { ...encrypted, files: 2 },
    rekey: toKey,
    outcome: "ok",
  },
  {
    when: "an encrypted clip turned plain",
    clip: encrypted,
    rekey: { to: "plain" },
    outcome: "ok",
  },
  {
    when: "a plain clip keyed",
    clip: { keyed: "plain" },
    rekey: { ...toKey, expects: "none" },
    outcome: "ok",
  },
  {
    when: "an encrypted clip with read-only links, each replaced",
    clip: { ...encrypted, readLinks: 2 },
    rekey: toKey,
    outcome: "ok",
  },
  {
    when: "a plain clip with a read-only link, keyed",
    clip: { keyed: "plain", readLinks: 1 },
    rekey: { ...toKey, expects: "none" },
    outcome: "ok",
  },
  {
    when: "a read-only link given since",
    clip: { ...encrypted, readLinks: 1 },
    rekey: { ...toKey, links: "fewer" },
    outcome: "linksChanged",
  },
  {
    when: "a read-only link turned off since",
    clip: encrypted,
    rekey: { ...toKey, links: "extra" },
    outcome: "linksChanged",
  },
  {
    when: "a read-only link given since, over an older version",
    clip: { ...encrypted, readLinks: 1, movedOn: true },
    rekey: { ...toKey, links: "fewer", olderVersion: true },
    outcome: "stale",
  },
  { when: "no clip", clip: null, rekey: toKey, outcome: "gone" },
  { when: "a clip expired", clip: { ...encrypted, expired: true }, rekey: toKey, outcome: "gone" },
  {
    when: "burn-after-read changed",
    clip: encrypted,
    rekey: { ...toKey, burnChanged: true },
    outcome: "changed",
  },
  {
    when: "burn-after-read changed, under another key",
    clip: encrypted,
    rekey: { ...toKey, burnChanged: true, expects: "other" },
    outcome: "changed",
  },
  {
    when: "another key",
    clip: encrypted,
    rekey: { ...toKey, expects: "other" },
    outcome: "encryption",
  },
  {
    when: "an encrypted clip, none named",
    clip: encrypted,
    rekey: { ...toKey, expects: "none" },
    outcome: "encryption",
  },
  {
    when: "a plain clip, a key named",
    clip: { keyed: "plain" },
    rekey: { ...toKey, expects: "other" },
    outcome: "encryption",
  },
  {
    when: "another key, over an older version",
    clip: { ...encrypted, movedOn: true },
    rekey: { ...toKey, expects: "other", olderVersion: true },
    outcome: "encryption",
  },
  {
    when: "a version the clip moved past",
    clip: { ...encrypted, movedOn: true },
    rekey: { ...toKey, olderVersion: true },
    outcome: "stale",
  },
  {
    when: "a version the clip moved past, a file left out",
    clip: { ...encrypted, movedOn: true, files: 1 },
    rekey: { ...toKey, olderVersion: true, fileKeys: "none" },
    outcome: "stale",
  },
  {
    // Each slot added moves the version on: the device decides again before it merges.
    when: "a version the clip moved past, a slot added since",
    clip: { ...encrypted, movedOn: true, linkSlots: 1 },
    rekey: { ...toKey, olderVersion: true, slots: "fewer" },
    outcome: "slotsChanged",
  },
  {
    when: "a slot added since",
    clip: { ...encrypted, linkSlots: 1 },
    rekey: { ...toKey, slots: "fewer" },
    outcome: "slotsChanged",
  },
  {
    when: "a slot revoked since",
    clip: encrypted,
    rekey: { ...toKey, slots: "extra" },
    outcome: "slotsChanged",
  },
  {
    when: "a slot added since, turned plain",
    clip: { ...encrypted, linkSlots: 1 },
    rekey: { to: "plain", slots: "fewer" },
    outcome: "slotsChanged",
  },
  {
    when: "a slot added since, a live file left out",
    clip: { ...encrypted, linkSlots: 1, files: 1 },
    rekey: { ...toKey, slots: "fewer", fileKeys: "none" },
    outcome: "slotsChanged",
  },
  {
    when: "a live file left out",
    clip: { ...encrypted, files: 1 },
    rekey: { ...toKey, fileKeys: "none" },
    outcome: "filesChanged",
  },
  {
    when: "a file the clip doesn't have",
    clip: encrypted,
    rekey: { ...toKey, fileKeys: "extra" },
    outcome: "filesChanged",
  },
  {
    when: "an encrypted clip turned plain with a live file",
    clip: { ...encrypted, files: 1 },
    rekey: { to: "plain" },
    outcome: "filesBlockEncryption",
  },
  {
    when: "a plain clip keyed with a live file",
    clip: { keyed: "plain", files: 1 },
    rekey: { ...toKey, expects: "none" },
    outcome: "filesBlockEncryption",
  },
  {
    when: "a plain clip keyed with a live file left out",
    clip: { keyed: "plain", files: 1 },
    rekey: { ...toKey, expects: "none", fileKeys: "none" },
    outcome: "filesChanged",
  },
];
