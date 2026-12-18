import { useSyncExternalStore } from "react";
import { appStorageKey, storedChoice } from "#/shared/lib";

/**
 * How this browser shows the text it edits, in every clip: formatted as it is typed (`live`, as
 * Obsidian's Live Preview), or every character as typed (`source`, as its Source mode).
 */
const EDIT_MODES = ["live", "source"] as const;
export type EditMode = (typeof EDIT_MODES)[number];

/** Where this browser keeps the choice; `live` is kept as no entry. */
export const EDIT_MODE_STORAGE_KEY = appStorageKey("edit-mode");

const choice = storedChoice(EDIT_MODE_STORAGE_KEY, EDIT_MODES, "live");

/**
 * The mode this browser edits text in, and how to choose it: one choice for every clip, page and
 * tab, each told when it changes. `live` on the server and until the person chooses.
 */
export function useEditMode(): { mode: EditMode; choose: (mode: EditMode) => void } {
  const mode = useSyncExternalStore(choice.subscribe, choice.current, () => "live" as const);
  return { mode, choose: choice.choose };
}
