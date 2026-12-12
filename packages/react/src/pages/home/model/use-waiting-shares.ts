"use client";

import { useEffect, useRef, useState } from "react";
import {
  discardShares,
  SHARE_ERROR_PARAM,
  SHARE_ERRORS,
  type ShareError,
  waitingShares,
  type WaitingShare,
} from "#/shared/share-target";

const SHARE_ERROR_VALUES: readonly string[] = Object.values(SHARE_ERRORS);
const isShareError = (value: string): value is ShareError => SHARE_ERROR_VALUES.includes(value);

/**
 * Takes `SHARE_ERROR_PARAM` off the page's address, so a reload doesn't say it again; the value it
 * had, null when none of `SHARE_ERRORS`.
 */
function takeShareError(): ShareError | null {
  const url = new URL(window.location.href);
  const error = url.searchParams.get(SHARE_ERROR_PARAM);
  if (error === null) return null;
  url.searchParams.delete(SHARE_ERROR_PARAM);
  window.history.replaceState(window.history.state, "", url);
  return isShareError(error) ? error : null;
}

/**
 * What other apps shared with the installed app (`waitingShares`), offered until each is added
 * to the form or discarded, and why a share didn't arrive; `loaded` once they were looked for. A
 * share added stays stored until the clip it went into is created (`created`), so a page shown
 * again (a language switch, a reload) offers it again rather than lose it.
 */
export function useWaitingShares() {
  // Null until they were looked for.
  const [shares, setShares] = useState<WaitingShare[] | null>(null);
  const [error, setError] = useState<ShareError | null>(null);
  const added = useRef<string[]>([]);

  useEffect(() => {
    // Taken once: under StrictMode the effect runs again, finding the address without it.
    const error = takeShareError();
    if (error) setError(error);
    let shown = true;
    // A browser that refuses storage holds no share: there is nothing to offer.
    waitingShares().then(
      (found) => shown && setShares(found),
      () => shown && setShares([]),
    );
    return () => {
      shown = false;
    };
  }, []);

  const hide = (id: string) => setShares((prev) => prev && prev.filter((share) => share.id !== id));

  return {
    shares: shares ?? [],
    loaded: shares !== null,
    error,
    dismissError: () => setError(null),
    /** Stops offering the share `id`, which the form holds now until its clip is created. */
    markAdded(id: string) {
      added.current.push(id);
      hide(id);
    },
    /** Deletes the share `id` unused, added to the form or not. */
    discard(id: string) {
      hide(id);
      added.current = added.current.filter((other) => other !== id);
      // One left behind is offered again, until it runs out (`SHARE_TTL_MS`).
      void discardShares([id]).catch(() => {});
    },
    /** Deletes the shares added to the form since, the clip now created from what it held. */
    created() {
      const ids = added.current;
      added.current = [];
      // One left behind is offered again, until it runs out (`SHARE_TTL_MS`).
      void discardShares(ids).catch(() => {});
    },
  };
}
