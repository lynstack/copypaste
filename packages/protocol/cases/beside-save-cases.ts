/**
 * When a save sent over the version before the clip's counts the save in flight beside it, from
 * the same tab, as merged. Two places hold the rule, each tested against these cases: whole saves
 * (`isBasedOn`, `packages/server/src/clip-save-checks.ts`) and appends
 * (`append_clip_update_as_authorized`).
 */
export const BESIDE_SAVE_CASES = [
  {
    when: "its own save alone wrote since, storing a state",
    lastSaveIsBeside: true,
    versionsSince: 1,
    stateStored: true,
    counts: true,
  },
  {
    when: "another save wrote last",
    lastSaveIsBeside: false,
    versionsSince: 1,
    stateStored: true,
    counts: false,
  },
  {
    when: "another write came before its own",
    lastSaveIsBeside: true,
    versionsSince: 2,
    stateStored: true,
    counts: false,
  },
  {
    // Saved without a state, it regrew the text from a seed of its own, which nothing else fits.
    when: "its own save stored no state",
    lastSaveIsBeside: true,
    versionsSince: 1,
    stateStored: false,
    counts: false,
  },
] as const;
