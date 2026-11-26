import type { ShellConfig } from "@copypaste/host/config";
import { REQUEST_ID_HEADER, validRequestId, type RequestHandler } from "@copypaste/host/log";
import type { Instrumentation } from "next";

/**
 * Logs an error Next.js caught on the server. It names the route by its file, never the
 * request's path, which can be a clip name. The ID is checked again: when the proxy itself
 * throws, the headers are the client's own.
 */
export function createOnRequestError(
  config: Pick<ShellConfig, "log">,
): Instrumentation.onRequestError {
  return (error, request, context) => {
    const id = request.headers[REQUEST_ID_HEADER];
    config.log("request_error", {
      error,
      request: {
        method: request.method,
        route: context.routePath,
        id: validRequestId(Array.isArray(id) ? id[0] : id),
      },
      handler: HANDLER_OF[context.routeType],
      digest: digestOf(error),
    });
  };
}

const HANDLER_OF: Record<
  Parameters<Instrumentation.onRequestError>[2]["routeType"],
  RequestHandler
> = { render: "page", route: "route", action: "action", proxy: "proxy" };

/** The ID React gives a server error, which an error page can show the reader. */
const digestOf = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "digest" in error &&
  typeof error.digest === "string"
    ? error.digest
    : undefined;
