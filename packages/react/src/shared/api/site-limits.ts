import type { SiteLimits } from "@copypaste/core/limits";
import { LIMIT_REFUSALS, type RefusalCode } from "@copypaste/core/refusals";

/** What a failed ask the record makes of itself leaves: its listeners ask again. */
const ignore = () => {};

/** How long after a failed ask the record asks again, while a page still waits on it. */
export const SITE_LIMITS_RETRY_MS = 5_000;

/**
 * This tab's record of the site's limits, as the server last told them (`load`): one record every
 * page of the tab reads, which tells each listener when it changes.
 */
export type SiteLimitsRecord = {
  /** The limits the server last told; null before it has. */
  get: () => SiteLimits | null;
  /**
   * Asks the server, sharing an ask already on its way unless `fresh`, which asks past any cached
   * answer. Resolves with the limits it records; rejects as the ask failed, recording nothing.
   */
  load: (options?: { fresh?: boolean }) => Promise<SiteLimits>;
  /**
   * Listens until the returned function is called; while any listens and the record has none,
   * it asks, and asks again `SITE_LIMITS_RETRY_MS` after each failure.
   */
  subscribe: (listener: () => void) => () => void;
  /**
   * Asks unless the record holds limits or an ask is on its way, a failure left to `subscribe`'s
   * retries: for a page about to need them.
   */
  prefetch: () => void;
  /** Asks again, fresh, after a refusal over a limit (`LIMIT_REFUSALS`); other codes, nothing. */
  refusedWith: (code: RefusalCode) => void;
  /** Forgets the limits held, an ask on its way and a retry due: a test's fresh start. */
  forget: () => void;
};

/** A record that asks the server with `ask`, fresh or not. */
export function createSiteLimitsRecord(
  ask: (options: { fresh: boolean }) => Promise<SiteLimits>,
): SiteLimitsRecord {
  let limits: SiteLimits | null = null;
  let asking: Promise<SiteLimits> | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  /** Moves on each `forget`, so an ask from before it records nothing. */
  let era = 0;
  const listeners = new Set<() => void>();

  function load({ fresh = false } = {}): Promise<SiteLimits> {
    if (asking && !fresh) return asking;
    const askedIn = era;
    const asked = ask({ fresh }).then(
      (told) => {
        if (askedIn !== era) return told;
        limits = told;
        for (const listener of listeners) listener();
        return told;
      },
      (err: unknown) => {
        retryWhileWaited();
        throw err;
      },
    );
    asking = asked;
    void asked.catch(ignore).finally(() => {
      if (asking === asked) asking = null;
    });
    return asked;
  }

  /** Asks while a listener waits on limits the record doesn't have and no ask is on its way. */
  const askWhileWaited = () => {
    if (limits || asking || listeners.size === 0) return;
    load().catch(ignore);
  };

  function retryWhileWaited() {
    if (retry !== null) return;
    retry = setTimeout(() => {
      retry = null;
      askWhileWaited();
    }, SITE_LIMITS_RETRY_MS);
  }

  return {
    get: () => limits,
    load,
    subscribe(listener) {
      listeners.add(listener);
      askWhileWaited();
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0 || retry === null) return;
        clearTimeout(retry);
        retry = null;
      };
    },
    refusedWith(code) {
      if (LIMIT_REFUSALS.has(code)) load({ fresh: true }).catch(ignore);
    },
    prefetch() {
      if (!limits && !asking) load().catch(ignore);
    },
    forget() {
      era += 1;
      limits = null;
      asking = null;
      if (retry !== null) clearTimeout(retry);
      retry = null;
    },
  };
}
