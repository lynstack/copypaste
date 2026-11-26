/**
 * Browsers cap the bytes of all in-flight keepalive bodies at 64 KiB together, and fail a request
 * past it; leave room for headers. Each client counts its own: a page makes one.
 */
const KEEPALIVE_MAX_BYTES = 60_000;

/**
 * The keepalive bodies of one client still on their way. `take` counts `bytes` in and answers
 * true when they fit under the browsers' cap, else counts nothing and answers false; `release`
 * counts out what a `take` that answered true counted in, once its request ended.
 */
export function keepaliveBudget() {
  let bytesInFlight = 0;
  return {
    take(bytes: number): boolean {
      if (bytesInFlight + bytes > KEEPALIVE_MAX_BYTES) return false;
      bytesInFlight += bytes;
      return true;
    },
    release(bytes: number): void {
      bytesInFlight -= bytes;
    },
  };
}
