/**
 * The writes made on a clip only under the key they were authorized under (`p_key_id`): deleting
 * it, and removing, beginning a copy of and confirming its files.
 */
export const KEYED_WRITES = [
  "delete",
  "removeFile",
  "removePendingFile",
  "beginFileCopy",
  "confirmFile",
] as const;
export type KeyedWrite = (typeof KEYED_WRITES)[number];

/**
 * A keyed write on a clip, unencrypted or encrypted, with a pending file, authorized under the
 * clip's key (none for an unencrypted clip), another, or none.
 */
export type AuthorizedKeyCase = {
  when: string;
  clip: "plain" | "encrypted";
  names: "clip's" | "other" | "none";
  /** "ok": the write went through; "changed": refused, for the API to authorize it again. */
  outcome: "ok" | "changed";
};

/**
 * What each keyed write returns for the key it names, checked under the clip's lock after its
 * burn-after-read. The SQL tests and the route tests' doubles (`lockedUnderKey`) run every case
 * on each of `KEYED_WRITES`.
 */
export const AUTHORIZED_KEY_CASES: readonly AuthorizedKeyCase[] = [
  { when: "a plain clip, authorized plain", clip: "plain", names: "none", outcome: "ok" },
  {
    when: "a plain clip, authorized under a key it no longer has",
    clip: "plain",
    names: "other",
    outcome: "changed",
  },
  { when: "an encrypted clip, under its key", clip: "encrypted", names: "clip's", outcome: "ok" },
  {
    when: "an encrypted clip, authorized under another key",
    clip: "encrypted",
    names: "other",
    outcome: "changed",
  },
  {
    when: "an encrypted clip, authorized plain",
    clip: "encrypted",
    names: "none",
    outcome: "changed",
  },
];
