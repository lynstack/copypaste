/** A file row of a clip, and whether it counts as attached to the clip. */
export type LiveFileCase = {
  when: string;
  uploaded: boolean;
  /** Its `confirm_by`, in ms from now. */
  confirmByMs: number;
  /** Its `expires_at`, in ms from now; null while pending, as the schema requires. */
  expiresAtMs: number | null;
  /** Counted towards the file limit, blocks an encryption change, and shown by a load. */
  live: boolean;
};

const WEEK_MS = 7 * 24 * 3_600_000;

/**
 * Whether a file still counts: `clip_file_is_live` (SQL), which the file limit, the confirm, a
 * load, the cleanup and the encryption trigger ask, and `isLiveFile` (files.ts), which the route
 * asks before the trigger does, both run these, so the two can't part.
 */
export const LIVE_FILE_CASES: readonly LiveFileCase[] = [
  { when: "uploaded", uploaded: true, confirmByMs: 60_000, expiresAtMs: WEEK_MS, live: true },
  {
    when: "uploaded, its confirm deadline long past",
    uploaded: true,
    confirmByMs: -3_600_000,
    expiresAtMs: WEEK_MS,
    live: true,
  },
  {
    when: "uploaded, a millisecond before its expiry",
    uploaded: true,
    confirmByMs: -3_600_000,
    expiresAtMs: 1,
    live: true,
  },
  {
    when: "uploaded, at its expiry",
    uploaded: true,
    confirmByMs: -3_600_000,
    expiresAtMs: 0,
    live: false,
  },
  {
    when: "uploaded, past its expiry, its confirm deadline still due",
    uploaded: true,
    confirmByMs: 60_000,
    expiresAtMs: -60_000,
    live: false,
  },
  {
    when: "pending, its confirm still due",
    uploaded: false,
    confirmByMs: 60_000,
    expiresAtMs: null,
    live: true,
  },
  {
    when: "pending, a millisecond before its deadline",
    uploaded: false,
    confirmByMs: 1,
    expiresAtMs: null,
    live: true,
  },
  {
    when: "pending, at its deadline",
    uploaded: false,
    confirmByMs: 0,
    expiresAtMs: null,
    live: false,
  },
  {
    when: "pending past its deadline",
    uploaded: false,
    confirmByMs: -60_000,
    expiresAtMs: null,
    live: false,
  },
];
