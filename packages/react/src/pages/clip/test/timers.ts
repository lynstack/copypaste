import { act } from "@testing-library/react";
import { vi } from "vitest";
import { RETRY_AFTER_MAX_MS } from "../model/text/autosave";

/** Lets `ms` of fake time pass, running every timer and promise due in it. */
export const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/**
 * Runs every timer and promise due now, moving no fake time: the fake server's responses and the
 * channel's messages (on 0 ms timers) arrive, and nothing that waits on a delay runs.
 */
export const flushPending = () => advance(0);

/**
 * Lets the longest wait a failed save takes before it is retried pass (`RETRY_AFTER_MAX_MS`),
 * with every save, retry and broadcast due before it.
 */
export const pastLongestSaveRetry = () => advance(RETRY_AFTER_MAX_MS);
