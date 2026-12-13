import {
  isRefusalCode,
  MOVED_ON,
  OUT_OF_ROOM,
  type REFUSALS,
  type RefusalCode,
} from "@copypaste/core/refusals";
import { type CatchUp, StaleRefusal } from "@copypaste/protocol/api";
import * as v from "valibot";
import { isTransientStatus, parseRetryAfter } from "../http/http-retry.ts";

/**
 * How a call failed: no response came (`offline`), none in time (`timedOut`), the API refused it
 * (`refused`), its response broke the API's contract (`unreadable`), or file storage refused an
 * upload (`storage`), whose status says nothing of the clip.
 */
export type ApiFailure = "offline" | "timedOut" | "refused" | "unreadable" | "storage";

const DESCRIPTIONS: Record<ApiFailure, (status: number, code: RefusalCode | null) => string> = {
  offline: () => "No answer came from the server",
  timedOut: () => "The server did not answer in time",
  refused: (status, code) => `The server refused the request (${status}${code ? ` ${code}` : ""})`,
  unreadable: (status) => `The server's answer does not match the API's contract (${status})`,
  storage: (status) => `File storage refused the upload (${status})`,
};

/** The refusals the API sends with a 404 status. */
type NotFoundCode = {
  [C in RefusalCode]: (typeof REFUSALS)[C]["status"] extends 404 ? C : never;
}[RefusalCode];

/** Each 404 refusal, by whether it says the clip itself is gone: a new one must be placed here. */
const SAYS_CLIP_GONE: Record<NotFoundCode, boolean> = {
  notFound: true,
  alreadyRevealed: true,
  fileNotFound: false,
  // To a link's holder, the clip is gone as far as it may know, whatever ended the link.
  linkGone: true,
};

const isNotFoundCode = (code: RefusalCode): code is NotFoundCode =>
  Object.hasOwn(SAYS_CLIP_GONE, code);

/**
 * A failed call of the clip API, or a failed upload to storage. It carries no words for a
 * person: each interface words it by `failure`, `status` and `code`; `message` is for developers.
 * Status 0 means no response arrived; 408, none in time.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly failure: ApiFailure;
  /** How long the server asked to wait before trying again, or null if it didn't say. */
  readonly retryAfterMs: number | null;
  /** The server's name for this refusal, or null when it gave none this client knows. */
  readonly code: RefusalCode | null;
  /**
   * Whether the response named a refusal code at all, known to this client or not: false for one
   * no route of the API returned (a path the site doesn't serve), or that never reached it.
   */
  readonly codeGiven: boolean;
  /** What a text save refused as "stale" lacks, to catch up without loading; null if not sent. */
  readonly catchUp: CatchUp | null;

  constructor(
    status: number,
    failure: ApiFailure,
    details: {
      retryAfterMs?: number | null;
      code?: RefusalCode | null;
      codeGiven?: boolean;
      catchUp?: CatchUp | null;
    } = {},
  ) {
    const code = details.code ?? null;
    super(DESCRIPTIONS[failure](status, code));
    this.name = "ApiError";
    this.status = status;
    this.failure = failure;
    this.retryAfterMs = details.retryAfterMs ?? null;
    this.code = code;
    this.codeGiven = details.codeGiven ?? code !== null;
    this.catchUp = details.catchUp ?? null;
  }

  /**
   * Whether the same request may succeed if retried (`isTransientStatus`): no response, none in
   * time, rate limited or a server error. Unlike `mayHaveCommitted`, true for 429 and `busy`, which
   * didn't commit, and false for a 2xx response this client can't read.
   */
  get transient(): boolean {
    return isTransientStatus(this.status);
  }

  /**
   * Whether the request may have committed though no response said so: none came, it timed out,
   * a server or gateway error naming no refusal, or a response this client can't read. A refusal
   * the API names (`codeGiven`), `busy` included, is its answer that it didn't carry the request
   * out. Unlike `transient`, false for 429 and `busy`, which didn't commit, and true for a 2xx
   * response this client can't read, which a retry reads the same.
   */
  get mayHaveCommitted(): boolean {
    if (this.status < 300) return true;
    return (this.status === 408 || this.status >= 500) && !this.codeGiven;
  }

  /**
   * Whether the clip is no longer as the request was checked against (`MOVED_ON`), or the
   * database refused it with a 409 naming no code: load the clip again before trying again.
   * False for a clip gone (`clipGone`), and for a code this client doesn't know.
   */
  get clipMovedOn(): boolean {
    if (this.code !== null) return MOVED_ON.has(this.code);
    return this.failure === "refused" && this.status === 409 && !this.codeGiven;
  }

  /**
   * Whether the site has no room for the request for now (`OUT_OF_ROOM`): what was sent is kept,
   * and not sent again on its own.
   */
  get outOfRoom(): boolean {
    return this.code !== null && OUT_OF_ROOM.has(this.code);
  }

  /**
   * Whether this client couldn't read the response: a refusal code it doesn't know, or a body
   * past the API's contract as it knows it. Its server may run a newer version than it.
   */
  get outOfStep(): boolean {
    return this.failure === "unreadable" || (this.code === null && this.codeGiven);
  }

  /**
   * Whether the API refused the call as the clip itself gone (`notFound`: expired or deleted;
   * `alreadyRevealed`: revealed). False for a file of it gone (`fileNotFound`), and for a 404
   * naming no code this client knows: no route returned it (a path the site doesn't serve, a
   * proxy's), or a newer server did (`outOfStep`), neither saying what became of the clip.
   */
  get clipGone(): boolean {
    return this.code !== null && isNotFoundCode(this.code) && SAYS_CLIP_GONE[this.code];
  }
}

/** The response's body checked against `schema`; a refusal throws as an ApiError. */
export function answer<S extends v.GenericSchema>(
  res: Response,
  body: { code?: unknown },
  schema: S,
): v.InferOutput<S> {
  if (!res.ok) {
    const code = isRefusalCode(body.code) ? body.code : null;
    const stale = code === "stale" ? v.safeParse(StaleRefusal, body) : null;
    throw new ApiError(res.status, "refused", {
      retryAfterMs: parseRetryAfter(res.headers.get("retry-after")),
      code,
      codeGiven: typeof body.code === "string",
      catchUp: stale?.success ? stale.output.catchUp : null,
    });
  }
  const parsed = v.safeParse(schema, body);
  // A client older or newer than the server it talks to, e.g. across a deployment.
  if (!parsed.success) throw new ApiError(res.status, "unreadable");
  return parsed.output;
}
