import { useSyncExternalStore } from "react";

/**
 * Whether the screen matches the media `query`, followed as it changes. `unknown`: the answer
 * where it can't be asked, on the server and without `matchMedia` (tests), so a server render
 * and the first client render agree.
 */
export function useMatchesMedia(query: string, unknown: boolean): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", onChange);
      return () => list?.removeEventListener("change", onChange);
    },
    () => window.matchMedia?.(query).matches ?? unknown,
    () => unknown,
  );
}
