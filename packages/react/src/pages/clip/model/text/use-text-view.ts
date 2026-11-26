import { useState } from "react";
import { clipStorageKey, detectTextFormat } from "#/shared/lib";

/** How this viewer reads a clip's text: Markdown shown formatted, or every character as typed. */
const TEXT_VIEWS = ["formatted", "raw"] as const;
type TextView = (typeof TEXT_VIEWS)[number];

const viewKey = (slug: string) => clipStorageKey("view", slug);

function storedView(slug: string): TextView | null {
  try {
    const stored = localStorage.getItem(viewKey(slug));
    return TEXT_VIEWS.find((view) => view === stored) ?? null;
  } catch {
    return null;
  }
}

function storeView(slug: string, view: TextView) {
  try {
    localStorage.setItem(viewKey(slug), view);
  } catch {
    // Unavailable (private mode): the choice holds until the page closes.
  }
}

/**
 * Prose and Markdown read best formatted; data and code, where `*` and `_` mean themselves, raw.
 */
export function viewFor(text: string): TextView {
  return detectTextFormat(text).prose ? "formatted" : "raw";
}

/**
 * This viewer's view of the clip `slug`: the one they chose on this device, else the one that
 * suits the first text the clip shows. Choosing stores it on this device; other devices keep
 * theirs.
 */
export function useTextView(slug: string, text: string) {
  const [chosen, setChosen] = useState(() => storedView(slug));
  const [suggested, setSuggested] = useState<TextView | null>(null);
  // Decided once, so the view doesn't flip under the reader as the text changes.
  if (suggested === null && text !== "") setSuggested(viewFor(text));

  const choose = (view: TextView) => {
    setChosen(view);
    storeView(slug, view);
  };
  return { view: chosen ?? suggested ?? "formatted", choose };
}
