import { longestResendWait } from "@copypaste/client/outbox";
import { expect } from "vitest";
import { RESEND_MAX_MS } from "#/shared/api";
import { advance, eventually } from "./clip-editor-tabs";
import { world } from "./fake-world";
import { flushPending } from "./timers";
import { SEAL_DEBOUNCE_MS } from "../model/text/draft-sealer";

export { flushPending, pastLongestSaveRetry } from "./timers";

/** Lets the debounced seal of an encrypted clip's text, kept for a hide, end. */
export const pastDraftSeal = () => advance(SEAL_DEBOUNCE_MS);

/** Waits until the server has seen one save attempt more than `before`, responded to or not. */
export const untilSaveAttempted = (before: number) =>
  eventually(() => expect(world.saveAttempts).toBe(before + 1));

/**
 * Moves the clock one millisecond on, and runs what is due: a load asked for after this comes
 * after a key the tab kept before it, which `opensNothing` may then drop.
 */
export const aMillisecondLater = () => advance(1);

/** Lets the longest wait before resend `attempt` (0: the first) pass, the resend with it. */
export const pastResend = (attempt: number) => advance(longestResendWait(attempt));

/**
 * Lets the longest backoff any resend waits pass (`RESEND_MAX_MS`): every write of the outbox
 * still failing is retried, however many tries it took, unless the server asked for longer.
 */
export const pastLongestResend = () => advance(RESEND_MAX_MS);

/**
 * Waits until the one page open joined the clip's channel, as it does once it holds the clip's
 * key, and loaded what it missed meanwhile (`onCatchUp`): a change made after, it misses.
 */
export async function untilJoinedAndCaughtUp() {
  await eventually(() => expect(world.members.size).toBe(1));
  await flushPending();
}

/**
 * Waits until the one page open listens to the clip's events alone, as it does without the clip's
 * key, and loaded what it missed meanwhile (`onEventsJoined`): a change made after, it hears.
 */
export async function untilListeningAndCaughtUp() {
  await eventually(() => expect(world.eventListeners.size).toBe(1));
  await flushPending();
}
