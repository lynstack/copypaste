/** A write to a clip, and how it leaves the clip's expiry. */
export type KeptWhileUsedCase = {
  when: string;
  /** Whether the clip was kept while in use before the write. */
  kept: boolean;
  /** The expiry the write sets: none (keep it while in use), its own, or another fixed one. */
  sets: "none" | "nothing" | "another";
  /** Kept while in use after it, and its expiry: the window from now, as before, or as set. */
  after: { kept: boolean; expires: "window" | "as before" | "as set" };
};

/**
 * What a write that moves the version does to the expiry: the `keep_while_used` trigger and
 * `keepWhileUsed` (the route world's double of it) both run these, so the two can't part.
 */
export const KEPT_WHILE_USED_CASES: readonly KeptWhileUsedCase[] = [
  {
    when: "a clip kept while in use takes any other write",
    kept: true,
    sets: "nothing",
    after: { kept: true, expires: "window" },
  },
  {
    when: "a clip with a fixed expiry takes any other write",
    kept: false,
    sets: "nothing",
    after: { kept: false, expires: "as before" },
  },
  {
    when: "a clip with a fixed expiry is asked to keep",
    kept: false,
    sets: "none",
    after: { kept: true, expires: "window" },
  },
  {
    when: "a clip kept while in use is asked to keep again",
    kept: true,
    sets: "none",
    after: { kept: true, expires: "window" },
  },
  {
    when: "a clip kept while in use is given a fixed expiry",
    kept: true,
    sets: "another",
    after: { kept: false, expires: "as set" },
  },
  {
    when: "a clip with a fixed expiry is given another",
    kept: false,
    sets: "another",
    after: { kept: false, expires: "as set" },
  },
];
