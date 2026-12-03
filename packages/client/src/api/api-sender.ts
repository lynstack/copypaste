import { ApiError } from "./api-error.ts";

/** A call's response and its JSON body (empty when it has none). */
export type Sent = { res: Response; body: { code?: unknown } };

const TIMED_OUT = Symbol("timed out");

/** How long a call to the API may take, body included, before it fails as worth retrying. */
export const API_TIMEOUT_MS = 30_000;

/**
 * Sends one call to the API at `url(apiPath)`, telling `onAnswer` each response's `Date` header
 * with its round trip: throws when none came within `API_TIMEOUT_MS` (408), none came at all
 * (status 0), or the caller's signal cancelled it (its reason).
 */
export function apiSender(
  url: (path: string) => string,
  onAnswer?: (date: string | null, sentAt: number, receivedAt: number) => void,
) {
  return async function sendOnce(apiPath: string, init: RequestInit): Promise<Sent> {
    const headers = new Headers(init.headers);
    if (init.body) headers.set("Content-Type", "application/json");

    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(TIMED_OUT), API_TIMEOUT_MS);
    const callerSignal = init.signal;
    const forwardCancel = () => deadline.abort(callerSignal?.reason);
    callerSignal?.addEventListener("abort", forwardCancel, { once: true });
    if (callerSignal?.aborted) forwardCancel();

    /** Why the request ended with no response: the caller's cancel, the timeout, or the network. */
    const failure = () => {
      if (callerSignal?.aborted) return callerSignal.reason as unknown;
      if (deadline.signal.reason === TIMED_OUT) return new ApiError(408, "timedOut");
      return new ApiError(0, "offline");
    };

    let res: Response;
    let body: { code?: unknown };
    const sentAt = Date.now();
    try {
      res = await fetch(url(apiPath), { ...init, headers, signal: deadline.signal });
      onAnswer?.(res.headers.get("date"), sentAt, Date.now());
      body = await res.json().catch((err: unknown) => {
        if (deadline.signal.aborted) throw err;
        return {};
      });
    } catch {
      throw failure();
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", forwardCancel);
    }
    return { res, body };
  };
}
