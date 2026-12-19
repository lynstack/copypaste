/** A write to a clip, and how it leaves the clip's expiry. */
export type KeptWhileUsedCase = {
  when: string;
  /**
   * The clip before the write: a fixed expiry, or kept while in use with less than its renewal's
   * threshold left (`kept, due`) or exactly that much (`kept, fresh`).
   */
  before: "fixed" | "kept, due" | "kept, fresh";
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
    when: "a clip kept while in use, due its renewal, takes any other write",
    before: "kept, due",
    sets: "nothing",
    after: { kept: true, expires: "window" },
  },
  {
    when: "a clip kept while in use, not yet due its renewal, takes any other write",
    before: "kept, fresh",
    sets: "nothing",
    after: { kept: true, expires: "as before" },
  },
  {
    when: "a clip with a fixed expiry takes any other write",
    before: "fixed",
    sets: "nothing",
    after: { kept: false, expires: "as before" },
  },
  {
    when: "a clip with a fixed expiry is asked to keep",
    before: "fixed",
    sets: "none",
    after: { kept: true, expires: "window" },
  },
  {
    when: "a clip kept while in use, not yet due its renewal, is asked to keep again",
    before: "kept, fresh",
    sets: "none",
    after: { kept: true, expires: "window" },
  },
  {
    when: "a clip kept while in use is given a fixed expiry",
    before: "kept, due",
    sets: "another",
    after: { kept: false, expires: "as set" },
  },
  {
    when: "a clip with a fixed expiry is given another",
    before: "fixed",
    sets: "another",
    after: { kept: false, expires: "as set" },
  },
];
