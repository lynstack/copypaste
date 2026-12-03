"use client";

import { MAX_KEY_PROOFS } from "@copypaste/protocol/api";
import type { HeldKey } from "./key-source";
import type { StoredKey } from "./key-store";

/**
 * A clip's key a tab holds (`HeldKey`), with no end of its own: when it was kept, and the clip it
 * was kept for, as `StoredKey` names them. A secret link's opener holds its secret, which Copy and
 * Share put back in the link, too.
 */
export type TabKey = HeldKey & Pick<StoredKey, "createdAt" | "keptAt">;

/** A clip's key as a request proves it: its id, and its write proof. */
export type ProvenKey = Pick<HeldKey, "keyId" | "proof">;

/** The keys one tab holds in memory, by clip name: never written to any storage. */
export type TabKeys = {
  /** Holds `key` for the clip `slug`, in place of any held for it. */
  hold: (slug: string, key: TabKey) => void;
  held: (slug: string) => TabKey | null;
  /** Forgets the key held for `slug` if it is the one under `keyId`, never a newer one. */
  forget: (slug: string, keyId: string) => void;
  /** Calls `onChange` after each key held or forgotten for `slug`, until the returned cleanup. */
  watch: (slug: string, onChange: () => void) => () => void;
  /**
   * Notes that a change of the tab's gives the clip `slug` the key `sent`, until the returned
   * release, called once the server responded to it for good: it may take the key before its
   * response reaches the tab, so the tab's requests prove that key too (`proven`).
   */
  sending: (slug: string, sent: ProvenKey) => () => void;
  /**
   * The keys every request about `slug` proves: the one held, then one a change of the tab's is
   * giving the clip (`sending`), up to `MAX_KEY_PROOFS`.
   */
  proven: (slug: string) => readonly ProvenKey[];
};

export function newTabKeys(): TabKeys {
  const held = new Map<string, TabKey>();
  const onTheirWay = new Map<string, ProvenKey[]>();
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
    forget: (slug, keyId) => {
      if (held.get(slug)?.keyId !== keyId) return;
      held.delete(slug);
      changed(slug);
    },
    watch: (slug, onChange) => {
      const set = watchers.get(slug) ?? new Set();
      watchers.set(slug, set.add(onChange));
      return () => void set.delete(onChange);
    },
    sending: (slug, sent) => {
      onTheirWay.set(slug, [...(onTheirWay.get(slug) ?? []), sent]);
      return () => {
        const left = (onTheirWay.get(slug) ?? []).filter((key) => key !== sent);
        if (left.length > 0) onTheirWay.set(slug, left);
        else onTheirWay.delete(slug);
      };
    },
    proven: (slug) => {
      const holding = held.get(slug);
      const keys = [...(holding ? [holding] : []), ...(onTheirWay.get(slug) ?? [])];
      // The key held is proved first; a key in flight that is the held one, once.
      const distinct = keys.filter(
        (key, at) => keys.findIndex((k) => k.keyId === key.keyId) === at,
      );
      return distinct.slice(0, MAX_KEY_PROOFS).map(({ keyId, proof }) => ({ keyId, proof }));
    },
  };
}

// Module memory outlives the React tree a language switch remounts, and nothing else: a reload or
// a closed tab drops every key.
const thisTab = newTabKeys();

/** The keys this tab holds until a reload, for every clip opened in it. */
export const tabKeys = (): TabKeys => thisTab;
