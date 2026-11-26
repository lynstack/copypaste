"use client";

import type { ClipGetResponse } from "@copypaste/protocol/api";
import { api } from "./clip-api";

// One-shot handoff of clip data to the clip page, so navigating there skips a second fetch.
const MAX_AGE_MS = 15_000;

/** A clip's response, and when it was asked for (epoch ms): it says nothing newer than that. */
type TakenClip = { res: Promise<ClipGetResponse>; requestedAt: number };

/** `keptAt` (epoch ms): when the entry was put here, from which it goes stale. */
const pending = new Map<string, TakenClip & { keptAt: number }>();

/**
 * Hands the clip page a response already in hand, e.g. right after creating the clip;
 * `requestedAt` (epoch ms): when the request that brought it was sent.
 */
export function primeClip(slug: string, res: ClipGetResponse, requestedAt: number) {
  pending.set(slug, { requestedAt, res: Promise.resolve(res), keptAt: Date.now() });
}

/** Starts fetching a clip before navigating to it. */
export function prefetchClip(slug: string) {
  const requestedAt = Date.now();
  const res = api.get(slug);
  res.catch(() => {}); // Consumed (and reported) by the clip page.
  pending.set(slug, { requestedAt, res, keptAt: requestedAt });
}

/** Returns the primed or prefetched response if fresh, otherwise fetches. */
export function takeClip(slug: string): TakenClip {
  const entry = pending.get(slug);
  pending.delete(slug);
  if (entry && Date.now() - entry.keptAt < MAX_AGE_MS) {
    return { requestedAt: entry.requestedAt, res: entry.res };
  }
  return { requestedAt: Date.now(), res: api.get(slug) };
}
