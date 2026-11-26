"use client";

const holders = new Set<() => boolean>();

const askBeforeLeaving = (e: BeforeUnloadEvent) => {
  if ([...holders].some((wouldLoseWork) => wouldLoseWork())) e.preventDefault();
};

/**
 * Asks before the tab closes or reloads whenever `wouldLoseWork` says leaving loses something
 * only this tab holds (words the server lacks), until the returned cleanup. One listener asks
 * every holder in the tab.
 */
export function guardLeaving(wouldLoseWork: () => boolean): () => void {
  const holder = () => wouldLoseWork();
  if (holders.size === 0) window.addEventListener("beforeunload", askBeforeLeaving);
  holders.add(holder);
  return () => {
    holders.delete(holder);
    if (holders.size === 0) window.removeEventListener("beforeunload", askBeforeLeaving);
  };
}
