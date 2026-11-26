// When to send a request again, and under what name.
export { backoffDelay } from "./backoff.ts";
export { isTransientStatus, parseRetryAfter } from "./http-retry.ts";
export { randomUuid } from "./random-uuid.ts";
