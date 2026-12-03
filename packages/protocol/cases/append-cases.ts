import { SAVE_CASE } from "./save-cases.ts";

/**
 * The clip an append case finds: its version, the version its stored state last folded the log
 * in at (`snapshot_version`), the versions whose appends the log holds since, and its key.
 */
export type AppendCaseClip = {
  version: number;
  foldedAt: number;
  log: readonly number[];
  encrypted?: boolean;
};

/** An append over `after`, under the clip's key, another's or none, `bytes` long. */
export type AppendCaseBody = { after: number; key: "clip's" | "other" | "none"; bytes: number };

/**
 * The key id an append or upload names as its key's: the clip's own (none if unencrypted),
 * another's, or none.
 */
export function keyIdOf(
  { key }: Pick<AppendCaseBody, "key">,
  clip: { encrypted?: boolean },
): string | null {
  if (key === "other") return SAVE_CASE.newKeyId;
  return key === "clip's" && clip.encrypted ? SAVE_CASE.keyId : null;
}

/** What the server returns: the versions appended since `after` it hands back, or a refusal. */
export type AppendCaseOutcome = { missed: readonly number[] } | "stale" | "encryption" | "logFull";

export type AppendCase = {
  when: string;
  clip: AppendCaseClip;
  append: AppendCaseBody;
  outcome: AppendCaseOutcome;
};

/** The log's limits in these cases, not the server's: how many updates, and their bytes. */
export const APPEND_LIMITS = { updates: 3, bytes: 16 } as const;

/** The update the log holds for the append at `seq`: 4 bytes of base64 naming its version. */
export const loggedUpdate = (seq: number) => btoa(String.fromCharCode(seq));

/** The version of a logged update, as `loggedUpdate` named it. */
export const seqOf = (update: string) => atob(update).charCodeAt(0);

/** An update of `bytes` bytes of base64 (a multiple of 4). */
export const updateOf = (bytes: number) => "QUFB".repeat(bytes / 4);

const folded = { version: 3, foldedAt: 1, log: [2, 3] } as const;
const ownKey = { key: "clip's", bytes: 4 } as const;

/**
 * Appends (`PUT /api/clip` with an `update`) and what the server returns for each, in the
 * order `append_clip_update_as_authorized` checks them: the key, the version, then the log's
 * limits. The SQL tests and the fake server the clip page's tests use both run every case. Who
 * may append and the clip it names are whole saves' rules (`SAVE_CASES`); the beside-save rule
 * has its own (`BESIDE_SAVE_CASES`).
 */
export const APPEND_CASES: readonly AppendCase[] = [
  {
    when: "an append over the clip's version",
    clip: folded,
    append: { ...ownKey, after: 3 },
    outcome: { missed: [] },
  },
  {
    when: "an append over a version since the fold, handed what came after",
    clip: folded,
    append: { ...ownKey, after: 2 },
    outcome: { missed: [3] },
  },
  {
    when: "an append over the fold itself, handed every update since",
    clip: folded,
    append: { ...ownKey, after: 1 },
    outcome: { missed: [2, 3] },
  },
  {
    // A setting's change moved the version on without an update to hand back.
    when: "an append over a version a setting's change moved past",
    clip: { version: 4, foldedAt: 1, log: [2, 3] },
    append: { ...ownKey, after: 3 },
    outcome: { missed: [] },
  },
  {
    when: "an append over a version older than the fold",
    clip: { version: 3, foldedAt: 2, log: [3] },
    append: { ...ownKey, after: 1 },
    outcome: "stale",
  },
  {
    when: "an append over a version the clip hasn't reached",
    clip: folded,
    append: { ...ownKey, after: 4 },
    outcome: "stale",
  },
  {
    when: "an append under a key the clip doesn't have",
    clip: folded,
    append: { ...ownKey, after: 3, key: "other" },
    outcome: "encryption",
  },
  {
    when: "a plain append to an encrypted clip",
    clip: { ...folded, encrypted: true },
    append: { ...ownKey, after: 3, key: "none" },
    outcome: "encryption",
  },
  {
    when: "an append under the clip's key",
    clip: { ...folded, encrypted: true },
    append: { ...ownKey, after: 3 },
    outcome: { missed: [] },
  },
  {
    // The key is checked first, so a device under an old key isn't sent what it can't read.
    when: "an append under another key, over a version older than the fold",
    clip: { version: 3, foldedAt: 2, log: [3] },
    append: { ...ownKey, after: 1, key: "other" },
    outcome: "encryption",
  },
  {
    when: "an append the log has room for the last of",
    clip: folded,
    append: { ...ownKey, after: 3, bytes: APPEND_LIMITS.bytes - 8 },
    outcome: { missed: [] },
  },
  {
    when: "an append past the log's count",
    clip: { version: 4, foldedAt: 1, log: [2, 3, 4] },
    append: { ...ownKey, after: 4 },
    outcome: "logFull",
  },
  {
    when: "an append past the log's bytes",
    clip: folded,
    append: { ...ownKey, after: 3, bytes: APPEND_LIMITS.bytes - 4 },
    outcome: "logFull",
  },
  {
    // Behind is checked first: the device catches up, then finds the log full.
    when: "an append past the log's count, over a version older than the fold",
    clip: { version: 5, foldedAt: 2, log: [3, 4, 5] },
    append: { ...ownKey, after: 1 },
    outcome: "stale",
  },
];
