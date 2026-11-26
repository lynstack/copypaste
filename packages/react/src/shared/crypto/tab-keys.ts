"use client";

import type { KeySource } from "./key-source";
import type { StoredKey } from "./key-store";

/**
 * A clip's key a tab holds, as `StoredKey` names its fields, with no end of its own, and what it
 * was made from: a secret link's secret, which Copy and Share put back in the link, too.
 */
export type TabKey = Pick<StoredKey, "key" | "salt" | "createdAt" | "keptAt"> & {
  source: KeySource;
};

/** The keys one tab holds in memory, by clip name: never written to any storage. */
export type TabKeys = {
  /** Holds `key` for the clip `slug`, in place of any held for it. */
  hold: (slug: string, key: TabKey) => void;
  held: (slug: string) => TabKey | null;
  /** Forgets the key held for `slug` if it is the one under `salt`, never a newer one. */
  forget: (slug: string, salt: string) => void;
  /** Calls `onChange` after each key held or forgotten for `slug`, until the returned cleanup. */
  watch: (slug: string, onChange: () => void) => () => void;
};

export function newTabKeys(): TabKeys {
  const held = new Map<string, TabKey>();
  const watchers = new Map<string, Set<() => void>>();
  const changed = (slug: string) => {
    for (const onChange of [...(watchers.get(slug) ?? [])]) onChange();
  };
  return {
    hold: (slug, key) => {
      held.set(slug, key);
      changed(slug);
    },
    held: (slug) => held.get(slug) ?? null,
    forget: (slug, salt) => {
      if (held.get(slug)?.salt !== salt) return;
      held.delete(slug);
      changed(slug);
    },
    watch: (slug, onChange) => {
      const set = watchers.get(slug) ?? new Set();
      watchers.set(slug, set.add(onChange));
      return () => void set.delete(onChange);
    },
  };
}

// Module memory outlives the React tree a language switch remounts, and nothing else: a reload or
// a closed tab drops every key.
const thisTab = newTabKeys();

/** The keys this tab holds until a reload, for every clip opened in it. */
export const tabKeys = (): TabKeys => thisTab;
