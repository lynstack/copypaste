/** The copy of an upload's registration that went first, as a retry finds it. */
type FirstRegistration = {
  /** The file its record names: still pending, uploaded or removed since; or none named. */
  file: "pending" | "uploaded" | "removed" | "none named";
  /** The clip it registered on: this one, or one the name held before this was made. */
  clip: "this" | "made before";
  /** How long ago it registered, given the window its upload link lasts, in ms. */
  ageMs: (windowMs: number) => number;
  /** Whether its record is still kept; an expired one is as none. */
  recordKept: boolean;
  /** The record its key is under is another kind of write's on this clip, naming the file. */
  otherWrite?: boolean;
};

export type RegisterAgainCase = {
  when: string;
  first: FirstRegistration;
  /** Answered with the first copy's file, or registered as a file of its own. */
  outcome: "replayed" | "registers anew";
};

const pending: FirstRegistration = {
  file: "pending",
  clip: "this",
  ageMs: () => 60_000,
  recordKept: true,
};

/**
 * A registration retried under its `Idempotency-Key`, and whether it gets the first copy's
 * file or one of its own: `register_clip_file_as_authorized` and the route world's double
 * of it run these, so the two can't part.
 */
export const REGISTER_AGAIN_CASES: readonly RegisterAgainCase[] = [
  { when: "its file still waits, its link valid", first: pending, outcome: "replayed" },
  {
    when: "its file's link is a second from expiring",
    first: { ...pending, ageMs: (windowMs) => windowMs - 1_000 },
    outcome: "replayed",
  },
  {
    when: "its file's link is half a second from expiring",
    first: { ...pending, ageMs: (windowMs) => windowMs - 500 },
    outcome: "replayed",
  },
  {
    when: "its file's link expires",
    first: { ...pending, ageMs: (windowMs) => windowMs },
    outcome: "registers anew",
  },
  {
    when: "its file was uploaded",
    first: { ...pending, file: "uploaded" },
    outcome: "registers anew",
  },
  {
    when: "its file was removed",
    first: { ...pending, file: "removed" },
    outcome: "registers anew",
  },
  {
    when: "its record names no file",
    first: { ...pending, file: "none named" },
    outcome: "registers anew",
  },
  {
    when: "it registered on a clip since made again",
    first: { ...pending, clip: "made before" },
    outcome: "registers anew",
  },
  {
    when: "its key's record is another kind of write's",
    first: { ...pending, otherWrite: true },
    outcome: "registers anew",
  },
  {
    when: "its record expired",
    first: { ...pending, recordKept: false },
    outcome: "registers anew",
  },
];
