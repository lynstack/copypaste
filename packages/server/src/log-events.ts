import type { RefusalCode } from "@copypaste/core/refusals";
import { exceptionAttributes, type LogAttributes } from "@copypaste/logger/exception";
import {
  failure,
  type EventRegistry,
  type EventSpec,
  type Failure,
} from "@copypaste/logger/logger";

/** Carries a request's ID from the host to the API, and back to the client in the response. */
export const REQUEST_ID_HEADER = "x-request-id";

/** The request a line is about. `route` is a template: a URL's path can hold a clip name. */
export interface RequestContext {
  method: string;
  route: string;
  id: string | null;
}

/** What each of the API's events is logged with: one is logged only through its entry here. */
export interface ServerLogInputs {
  /** A route threw something other than an `HttpError`. */
  api_error: Failure & { request: RequestContext };
  /**
   * A route responded with a server failure it named (an `HttpError` of 500 or more, such as 503
   * `busy`); refusals under 500 are the API working, and go unlogged but for `limit_refused`.
   */
  request_failed: {
    request: RequestContext;
    status: number;
    /** The English message the response carries: never a clip's name or content. */
    message: string;
    code: RefusalCode | undefined;
  };
  /** A limit on an address or on the whole site refused a request (`logRefusedAtLimit`). */
  limit_refused: {
    request: RequestContext;
    code: RefusalCode;
    /** The requests refused so since the last such line this server wrote, this one among them. */
    refusedRequests: number;
  };
  /**
   * A request held no address in the header the host names for it, and spends from the budget all
   * such requests share (`UNKNOWN_ADDRESS`).
   */
  client_address_unknown: { header: string };
  /** Live sync is an enhancement: the change was saved, its devices weren't told. */
  announce_error: Failure;
  burn_link_failed: Failure;
  cleanup: {
    expiredClips: number;
    /**
     * Objects deleted from storage and dropped from the queue: one another write holds is deleted
     * but stays queued, to be deleted again next run, and isn't counted.
     */
    forgottenObjects: number;
    /** Objects storage couldn't delete this run, put off to the next. */
    failedObjects: number;
    /** Queued objects still due once the run ended: the backlog. */
    pendingObjects: number;
    durationMs: number;
    databaseBytes: number;
    /** What the site's files take in the store as its limit counts them; 0 with no file store. */
    fileStorageBytes: number;
  };
  /** The database nears `databaseSizeLimitBytes`: on a plan capped there, saves fail past it. */
  database_near_limit: { databaseBytes: number; limitBytes: number };
  /** The site's files near `fileStorageLimitBytes`: past it every upload is refused. */
  file_storage_near_limit: { fileStorageBytes: number; limitBytes: number };
}

/** How the API writes a line: a logger made on a registry holding `SERVER_LOG_EVENTS`. */
export type ServerLog = <E extends keyof ServerLogInputs & string>(
  event: E,
  input: ServerLogInputs[E],
) => void;

const requestAttributes = ({ method, route, id }: RequestContext): LogAttributes => ({
  "http.request.method": method,
  "http.route": route,
  "request.id": id ?? undefined,
});

/**
 * A failure while handling `request`: the fixed `message`, never the error's own, the error's
 * `exceptionAttributes`, and the request's route and ID.
 */
export const requestFailure = (
  message: string,
): EventSpec<Failure & { request: RequestContext }> => ({
  level: "error",
  describe: ({ error, request }) => ({
    message,
    attributes: { ...requestAttributes(request), ...exceptionAttributes(error) },
  }),
});

export const SERVER_LOG_EVENTS: EventRegistry<ServerLogInputs> = {
  api_error: requestFailure("An API route failed unexpectedly"),
  request_failed: {
    level: "warn",
    describe: ({ request, status, message, code }) => ({
      message,
      attributes: {
        ...requestAttributes(request),
        "http.response.status_code": status,
        "error.type": code ?? String(status),
      },
    }),
  },
  limit_refused: {
    level: "warn",
    describe: ({ request, code, refusedRequests }) => ({
      message: "A limit on an address or on the site refused a request",
      attributes: {
        ...requestAttributes(request),
        "error.type": code,
        "limits.refused_requests": refusedRequests,
      },
    }),
  },
  client_address_unknown: {
    level: "warn",
    describe: ({ header }) => ({
      message: "A request held no client address in the header CLIENT_ADDRESS_HEADER names",
      attributes: { "limits.address_header": header },
    }),
  },
  announce_error: failure("error", "Couldn't announce a change to live sync"),
  burn_link_failed: failure("error", "Couldn't sign a burn-after-read clip's file links"),
  cleanup: {
    level: "info",
    describe: ({
      expiredClips,
      forgottenObjects,
      failedObjects,
      pendingObjects,
      durationMs,
      databaseBytes,
      fileStorageBytes,
    }) => ({
      message: "Cleaned up expired clips and their files",
      attributes: {
        "cleanup.expired_clips": expiredClips,
        "cleanup.forgotten_objects": forgottenObjects,
        "cleanup.failed_objects": failedObjects,
        "cleanup.pending_objects": pendingObjects,
        "cleanup.duration_ms": durationMs,
        "cleanup.database_bytes": databaseBytes,
        "cleanup.file_storage_bytes": fileStorageBytes,
      },
    }),
  },
  database_near_limit: {
    level: "warn",
    describe: ({ databaseBytes, limitBytes }) => ({
      message: "The database nears its size limit; past it every save fails",
      attributes: {
        "cleanup.database_bytes": databaseBytes,
        "cleanup.database_limit_bytes": limitBytes,
      },
    }),
  },
  file_storage_near_limit: {
    level: "warn",
    describe: ({ fileStorageBytes, limitBytes }) => ({
      message: "The site's files near their storage limit; past it every upload is refused",
      attributes: {
        "cleanup.file_storage_bytes": fileStorageBytes,
        "cleanup.file_storage_limit_bytes": limitBytes,
      },
    }),
  },
};
