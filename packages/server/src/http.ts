import { isRefusalCode, REFUSALS, type RefusalCode } from "@copypaste/core/refusals";
import { ReadRefused } from "@copypaste/db/driver";
import { CLIP_LINK_HEADER, CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { logRefusedAtLimit } from "./limit-log.ts";
import { REQUEST_ID_HEADER, type RequestContext } from "./log-events.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * An error with a status code and an English message that is safe to send. `code` names a
 * refusal a person can meet: clients show their own words for it and act on it.
 */
export class HttpError extends Error {
  readonly status: number;
  readonly code: RefusalCode | undefined;
  /** What the refusal tells beside its message and code (a stale save's catch-up). */
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    code?: RefusalCode,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** The refusal `code` as an HttpError, with the status and message every route gives it. */
export function refused(code: RefusalCode, details: Record<string, unknown> = {}): HttpError {
  return new HttpError(REFUSALS[code].status, REFUSALS[code].error, code, details);
}

/** A change the database's own check refused, as the API refusal it names (a plain 409 if none). */
export function refusedByDatabase({ reason, code }: { reason: string; code: string | null }) {
  return isRefusalCode(code) ? refused(code) : new HttpError(409, reason);
}

/**
 * What the router passes a route: the params its path names, and the route's template, which
 * logs name it by, never its path.
 */
export type RouteParams<Params extends Record<string, string>> = {
  params: Promise<Params>;
  route: string;
};

/** The params of a route on a clip's file: the file's id; the clip's name is in a header. */
export type FileParams = RouteParams<{ fileId: string }>;

/** The params of a route on a clip's link: the link's id; the clip's name is in a header. */
export type LinkParams = RouteParams<{ linkId: string }>;

/**
 * Clip names are secrets, so no response may be cached or indexed; one a cache keeps anyway is
 * kept apart for each clip, which a request names in a header (its name, or a link's token), not
 * its URL.
 */
const PRIVATE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
  Vary: `${CLIP_NAME_HEADER}, ${CLIP_LINK_HEADER}`,
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { ...PRIVATE_HEADERS, ...headers } });
}

/** 304: what the request's If-None-Match names, `etag`, is current. */
export function notModified(etag: string): Response {
  return new Response(null, { status: 304, headers: { ...PRIVATE_HEADERS, ETag: etag } });
}

/**
 * A route on `deps`: turns a thrown HttpError into its JSON response, logged when 500 or more or
 * refused at a limit on an address or the site (`logRefusedAtLimit`), a read the database refused
 * (`ReadRefused`) into the refusal it names, and anything else into a generic 500, logged.
 */
export function handle<Params extends Record<string, string>>(
  fn: (deps: ServerDeps, req: Request, ctx: RouteParams<Params>) => Promise<Response>,
) {
  return (deps: ServerDeps) =>
    async (req: Request, ctx: RouteParams<Params>): Promise<Response> => {
      try {
        return await fn(deps, req, ctx);
      } catch (thrown) {
        const err = thrown instanceof ReadRefused ? refusedByDatabase(thrown.refusal) : thrown;
        if (err instanceof HttpError) {
          if (err.status >= 500) {
            deps.log("request_failed", {
              request: requestContext(req, ctx.route),
              status: err.status,
              message: err.message,
              code: err.code,
            });
          }
          logRefusedAtLimit(deps, err.code, requestContext(req, ctx.route));
          const code = err.code ? { code: err.code } : {};
          return json({ error: err.message, ...code, ...err.details }, err.status);
        }
        deps.log("api_error", { error: err, request: requestContext(req, ctx.route) });
        return json({ error: "Internal server error" }, 500);
      }
    };
}

function requestContext(req: Request, route: string): RequestContext {
  return {
    method: req.method,
    route,
    id: req.headers.get(REQUEST_ID_HEADER),
  };
}
