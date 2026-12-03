/** The room these cases give a clip's entries, not the protocol's: how many, and their bytes. */
export const ENTRY_LIMITS = { entries: 3, bytes: 16 } as const;

/**
 * An entry of `bytes` bytes as stored, in fewer characters: a side that counts characters, not
 * bytes, finds room these cases say is taken.
 */
export const entryOf = (bytes: number) => "é".repeat(Math.floor(bytes / 2)) + "e".repeat(bytes % 2);

/**
 * The clip a send finds: unencrypted ("plain") or encrypted, expired or not, and the bytes of
 * each entry it holds unmerged, oldest first.
 */
export type SendEntryClip = {
  keyed: "plain" | "encrypted";
  expired?: boolean;
  holds?: readonly number[];
};

/**
 * An entry sent into a clip by a link (`send_clip_entry_as_authorized`): by the clip's write-only
 * link, its read-only link, a link it no longer holds ("off") or another clip's write-only link;
 * sealed to the clip's key (as written, to an unencrypted clip), to another key, or to none;
 * `bytes` long as stored; authorized against a burn-after-read setting that moved since
 * (`burnChanged`); a copy of a request that committed already, sealed to the clip's key
 * (`replayed`: the clip holds its record); or under the key of another write's record, which the
 * clip holds (`otherWrite`).
 */
export type SendEntryCase = {
  when: string;
  clip: SendEntryClip | null;
  send: {
    by: "write" | "read" | "off" | "other clip's";
    key: "clip's" | "other" | "none";
    bytes: number;
    burnChanged?: boolean;
    replayed?: boolean;
    otherWrite?: boolean;
  };
  outcome: "ok" | "gone" | "changed" | "encryption" | "replayed" | "full";
};

const plain = { keyed: "plain" } as const;
const encrypted = { keyed: "encrypted" } as const;
const byLink = { by: "write", key: "clip's", bytes: 4 } as const;
const { entries: MAX, bytes: MAX_BYTES } = ENTRY_LIMITS;
/** A clip holding one entry fewer than it may, 4 bytes each. */
const oneLeft = { ...plain, holds: Array.from({ length: MAX - 1 }, () => 4) } as const;
/** A clip holding as many entries as it may, 4 bytes each. */
const full = { ...plain, holds: Array.from({ length: MAX }, () => 4) } as const;

/**
 * Entries sent and what `send_clip_entry_as_authorized` returns for each, in the order it checks
 * them: the clip live, what the send was authorized against and the link, the key, the request's
 * own record, the room (`ENTRY_LIMITS`, which every runner gives the send). The SQL tests and the
 * route tests' double (`test/entry-doubles.ts`) run every case; the clip page's fake server, which
 * sends as a link's holder under the clip's key whatever link is named, the ones about room.
 */
export const SEND_ENTRY_CASES: readonly SendEntryCase[] = [
  { when: "an entry into an unencrypted clip", clip: plain, send: byLink, outcome: "ok" },
  {
    when: "an entry sealed to an encrypted clip's key",
    clip: encrypted,
    send: byLink,
    outcome: "ok",
  },
  { when: "an entry into no clip", clip: null, send: byLink, outcome: "gone" },
  {
    when: "an entry into an expired clip",
    clip: { ...plain, expired: true },
    send: byLink,
    outcome: "gone",
  },
  {
    when: "an entry into a clip whose burn-after-read moved",
    clip: plain,
    send: { ...byLink, burnChanged: true },
    outcome: "changed",
  },
  {
    when: "an entry by a link the clip no longer holds",
    clip: plain,
    send: { ...byLink, by: "off" },
    outcome: "changed",
  },
  {
    when: "an entry by another clip's write-only link",
    clip: plain,
    send: { ...byLink, by: "other clip's" },
    outcome: "changed",
  },
  {
    when: "an entry by a read-only link",
    clip: plain,
    send: { ...byLink, by: "read" },
    outcome: "changed",
  },
  {
    when: "an entry as written into an encrypted clip",
    clip: encrypted,
    send: { ...byLink, key: "none" },
    outcome: "encryption",
  },
  {
    when: "an entry sealed to another key than the clip's",
    clip: encrypted,
    send: { ...byLink, key: "other" },
    outcome: "encryption",
  },
  {
    when: "a sealed entry into an unencrypted clip",
    clip: plain,
    send: { ...byLink, key: "other" },
    outcome: "encryption",
  },
  {
    // The link is checked first: one turned off learns nothing of the clip's key.
    when: "an entry sealed to another key, by a link the clip no longer holds",
    clip: encrypted,
    send: { ...byLink, by: "off", key: "other" },
    outcome: "changed",
  },
  {
    when: "a copy of a request that sent the entry",
    clip: plain,
    send: { ...byLink, replayed: true },
    outcome: "replayed",
  },
  {
    // The key is checked before the record: a copy sealed to another key says so.
    when: "a copy of a request that sent the entry, sealed to another key",
    clip: encrypted,
    send: { ...byLink, key: "other", replayed: true },
    outcome: "encryption",
  },
  {
    // Only the record of an entry sent answers for one: another write's sends it.
    when: "an entry under the key of another write's record",
    clip: plain,
    send: { ...byLink, otherWrite: true },
    outcome: "ok",
  },
  {
    // Its record is checked before the room: the copy of the entry that filled the clip.
    when: "a copy of the request whose entry filled the clip",
    clip: oneLeft,
    send: { ...byLink, replayed: true },
    outcome: "replayed",
  },
  { when: `the last of ${MAX} entries`, clip: oneLeft, send: byLink, outcome: "ok" },
  { when: `an entry past ${MAX}`, clip: full, send: byLink, outcome: "full" },
  {
    when: `an entry that takes the clip's to ${MAX_BYTES} bytes`,
    clip: { ...plain, holds: [4] },
    send: { ...byLink, bytes: MAX_BYTES - 4 },
    outcome: "ok",
  },
  {
    when: `an entry that takes the clip's past ${MAX_BYTES} bytes`,
    clip: { ...plain, holds: [4] },
    send: { ...byLink, bytes: MAX_BYTES - 3 },
    outcome: "full",
  },
];

/**
 * Entries taken from a clip that holds `held` of them (`take_clip_entries`): up to the
 * `through`-th it holds, oldest first (past the last: an entry it no longer holds, or never
 * did), `count` of them as the device read them.
 */
export type TakeEntriesCase = {
  when: string;
  held: number;
  take: { through: number; count: number };
  /** Whether they are taken; none are otherwise. */
  taken: boolean;
};

/**
 * The seq a case's take names: that of the `through`-th of the entries whose seqs are `seqs`,
 * oldest first, or as far past the last as `through` is.
 */
export function seqThrough(seqs: readonly number[], through: number): number {
  return seqs[through - 1] ?? (seqs.at(-1) ?? 0) + through - seqs.length;
}

/**
 * Takes of a clip's entries and whether `take_clip_entries` takes them: only while the clip holds
 * exactly the count named up to the one named, at least one. The SQL tests and the route tests'
 * doubles run every case through each write that takes entries (a drop,
 * `drop_clip_entries_as_authorized`, and an append that merges them,
 * `append_clip_update_as_authorized`); the clip page's fake server through its take, and through
 * its drop and append the ones whose count a request may name (`TakenEntries`).
 */
export const TAKE_ENTRIES_CASES: readonly TakeEntriesCase[] = [
  { when: "every entry the clip holds", held: 3, take: { through: 3, count: 3 }, taken: true },
  {
    when: "its oldest entries, leaving one sent since",
    held: 3,
    take: { through: 2, count: 2 },
    taken: true,
  },
  {
    when: "one fewer than it holds up to the one named",
    held: 3,
    take: { through: 2, count: 1 },
    taken: false,
  },
  {
    // What a device read before another request took the oldest.
    when: "one more than it holds up to the one named",
    held: 3,
    take: { through: 2, count: 3 },
    taken: false,
  },
  {
    when: "the entries read, once another request took every one",
    held: 0,
    take: { through: 2, count: 2 },
    taken: false,
  },
  { when: "none of the entries it holds", held: 3, take: { through: 2, count: 0 }, taken: false },
  {
    when: "none, of a clip that holds none",
    held: 0,
    take: { through: 1, count: 0 },
    taken: false,
  },
];
