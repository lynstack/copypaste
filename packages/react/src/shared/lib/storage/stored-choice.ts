/**
 * One of `choices` a person makes for this browser, kept in `localStorage` under `key` (an
 * `appStorageKey`): `fallback` until they choose, and kept as no entry when they choose it. Every
 * page of every tab reads the one choice and is told when it changes.
 */
export function storedChoice<Choice extends string>(
  key: string,
  choices: readonly Choice[],
  fallback: Choice,
) {
  const listeners = new Set<() => void>();
  /** A choice this browser refused to store (blocked or full storage), kept for this page. */
  let unstored: Choice | null = null;

  return {
    /** The choice in effect here: one storage refused, else the stored one, else `fallback`. */
    current(): Choice {
      if (unstored) return unstored;
      try {
        const value = localStorage.getItem(key);
        return choices.find((choice) => choice === value) ?? fallback;
      } catch {
        return fallback;
      }
    },

    /** Stores `choice` (for this page only if storage refuses it) and tells subscribers. */
    choose(choice: Choice): void {
      try {
        if (choice === fallback) localStorage.removeItem(key);
        else localStorage.setItem(key, choice);
        unstored = null;
      } catch {
        unstored = choice;
      }
      for (const listener of listeners) listener();
    },

    /** Calls `onChange` when the choice changes here or in another tab; returns how to stop. */
    subscribe(onChange: () => void): () => void {
      const onStorage = (e: StorageEvent) => {
        if (e.key !== key && e.key !== null) return;
        // Another tab's stored choice is newer than one this tab couldn't store.
        unstored = null;
        onChange();
      };
      listeners.add(onChange);
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}
