import { REQUEST_ID_HEADER } from "@copypaste/server/log-events";

export { REQUEST_ID_HEADER };

/** Headers a host or load balancer may have put an ID in already, the host's own first. */
const INCOMING_ID_HEADERS = ["x-vercel-id", REQUEST_ID_HEADER] as const;

// Anything else is replaced: the ID goes into every log line of the request.
const ID_PATTERN = /^[\w.:-]{1,128}$/;

/** `id` if it is fit to log, else null. */
export function validRequestId(id: string | null | undefined): string | null {
  return typeof id === "string" && ID_PATTERN.test(id) ? id : null;
}

/** The ID the host gave the request, or a new one. */
export function requestIdFor(headers: Headers): string {
  for (const name of INCOMING_ID_HEADERS) {
    const id = validRequestId(headers.get(name));
    if (id !== null) return id;
  }
  return crypto.randomUUID();
}
