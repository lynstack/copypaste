import { failure, type EventRegistry, type Failure } from "@copypaste/logger/logger";
import {
  requestFailure,
  SERVER_LOG_EVENTS,
  type RequestContext,
  type ServerLogInputs,
} from "@copypaste/server/log-events";

/** What a request failed in: a page's render, a Route Handler, a server action, the proxy. */
export type RequestHandler = "page" | "route" | "action" | "proxy";

/**
 * What each event is logged with: an event is logged only through its entry here, the API's
 * from @copypaste/server. The logger adds its own, `log_config_error`, when a setting is
 * malformed.
 */
export interface LogInputs extends ServerLogInputs {
  /**
   * The framework caught an error no API route handled. `digest`: the ID React gives a server
   * error, which the page reports too (`react.error.digest`); unset without one.
   */
  request_error: Failure & { request: RequestContext; handler: RequestHandler; digest?: string };
  csp_config_error: Failure;
  /** Live sync's settings name a server a client can't reach: `/api/live-sync` names none. */
  live_sync_config_error: Failure;
  /** Tracing's settings are malformed, so the server makes no spans. */
  tracing_config_error: Failure;
}

export const LOG_EVENTS: EventRegistry<LogInputs> = {
  ...SERVER_LOG_EVENTS,
  request_error: {
    level: "error",
    describe: (input) => {
      const { message, attributes } = requestFailure(
        "The framework caught a server error",
      ).describe(input);
      return {
        message,
        attributes: {
          ...attributes,
          "request.handler": input.handler,
          "react.error.digest": input.digest,
        },
      };
    },
  },
  csp_config_error: failure(
    "error",
    "A host setting is missing or malformed; the CSP leaves it out",
  ),
  live_sync_config_error: failure(
    "warn",
    "A live-sync setting is missing or malformed; clients other than the page get no live sync",
  ),
  tracing_config_error: failure("error", "A tracing setting is malformed; no spans are made"),
};
