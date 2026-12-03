import { ApiError } from "@copypaste/client/api";
import type { RefusalCode } from "@copypaste/core/refusals";
import { apiFailureWords, REFUSAL_WORDS } from "./failure-words.ts";

/**
 * Each kind of failure, by the exit code it ends the CLI with, so a script or an agent can branch
 * on it without reading the words: 0 is success, and these never change meaning.
 */
export const EXIT_CODES = {
  /** Anything else. */
  failed: 1,
  /** The command, a name, a link, a file or the site's URL isn't one it can use. */
  usage: 2,
  /** No clip, or no file, by that name: it expired, was deleted or never existed. */
  notFound: 3,
  /** The clip is encrypted, and no passphrase was given or the one given is wrong. */
  passphrase: 4,
  /** It deletes something, and no one agreed: pass `--reveal` or `--yes` to. */
  confirm: 5,
  /** The site refused it, or would; `code` says why (`REFUSALS`, or the CLI's own). */
  refused: 6,
  /** The site didn't respond, or failed: worth trying again later. */
  offline: 7,
  /** Stopped at a question (Ctrl-C), as a shell says a process Ctrl-C ended. */
  cancelled: 130,
} as const;

/**
 * The signals that stop a command, by the exit code a shell gives a process each ends: Ctrl-C,
 * and the request to stop that a tool or an agent's runner sends.
 */
export const STOP_SIGNALS = { SIGINT: EXIT_CODES.cancelled, SIGTERM: 143 } as const;

export type FailureKind = keyof typeof EXIT_CODES;

/**
 * The codes a failure is named by beside the site's refusal codes (`REFUSALS`), each with what
 * it means: a kind's own name when nothing names it more closely, how a request failed, and the
 * CLI's own. The README lists each, in these words.
 */
export const CLI_CODES = {
  failed: "Anything else.",
  usage: "A command, name, link, file or site URL it can't use.",
  passphrase: "The passphrase, or the key a secret link carries, is missing or wrong.",
  confirm: "Nothing confirmed a command that deletes something.",
  cancelled: "Stopped with Ctrl-C.",
  offline: "No answer came from the site.",
  timedOut: "No answer came from the site in time.",
  serverError: "The site failed (a 5xx status).",
  rateLimited: "The site is getting too many requests (429).",
  refused: "The site refused it without naming why.",
  unreadable: "The site's answer isn't one this CLI can read: update it.",
  storage: "The file store refused an upload.",
  notASite: "No CopyPaste site answered at that URL.",
  sealed: "The clip burns after reading: showing it needs --reveal.",
  notText: "The input isn't text a clip can hold.",
  mayHaveLanded:
    "An append may have landed before the clip changed: read it before appending again.",
} as const;
type CliCode = keyof typeof CLI_CODES;

/** What names a failure more closely than its kind: a refusal of the site's, or the CLI's. */
export type FailureCode = RefusalCode | CliCode;

/** A failure the CLI words itself, of `kind`; `code` names it more closely (default: `kind`). */
export class CliError extends Error {
  override name = "CliError";
  readonly kind: FailureKind;
  readonly code: FailureCode;
  constructor(kind: FailureKind, message: string, code?: FailureCode) {
    super(message);
    this.kind = kind;
    this.code = code ?? kind;
  }
}

/**
 * What a failure is, for the person (`message`) and for a script (`kind`, `code`). Commander's
 * own failures, which `program.ts` writes itself, take its code (`commander.missingArgument`).
 */
export type Failure = { kind: FailureKind; code: FailureCode; message: string };

/** The code of each transient status the site returns itself; any other is a server error. */
const TRANSIENT_STATUS_CODES: Readonly<Record<number, CliCode>> = {
  408: "timedOut",
  429: "rateLimited",
};

/** The code of a failed request `err` worth trying again later: a status's, else how it failed. */
const transientCode = (err: ApiError): CliCode => {
  if (err.failure !== "refused") return err.failure;
  return TRANSIENT_STATUS_CODES[err.status] ?? "serverError";
};

/** What the CLI says of a 404 with no refusal code: no route of a CopyPaste API is there. */
export const NOT_A_SITE = "No CopyPaste site answered there: check the link, or --server.";

/**
 * `err` as a `Failure`, worded for the terminal (`failure-words.ts`): a refusal by its code, a
 * clip or file gone (`clipGone`, `fileNotFound`) as not found, the API's 404 naming no code as a
 * URL that names no site (`NOT_A_SITE`, a usage error), no response, a server error or too many
 * requests as offline (`serverError`, `rateLimited`), and anything else (a 404 of storage, or
 * naming a code this CLI doesn't know) as failed.
 */
export function failureOf(err: unknown): Failure {
  if (err instanceof CliError) return { kind: err.kind, code: err.code, message: err.message };
  if (err instanceof ApiError) {
    if (err.failure === "refused" && err.status === 404 && !err.codeGiven) {
      return { kind: "usage", code: "notASite", message: NOT_A_SITE };
    }
    const message = err.code ? REFUSAL_WORDS[err.code] : apiFailureWords(err);
    if (err.code !== null && (err.clipGone || err.code === "fileNotFound")) {
      return { kind: "notFound", code: err.code, message };
    }
    if (err.code) return { kind: "refused", code: err.code, message };
    if (err.transient) return { kind: "offline", code: transientCode(err), message };
    return { kind: "failed", code: err.failure, message };
  }
  return {
    kind: "failed",
    code: "failed",
    message: err instanceof Error ? err.message : String(err),
  };
}

/** What to tell the person about `err` (`failureOf`'s message). */
export const describeFailure = (err: unknown) => failureOf(err).message;
