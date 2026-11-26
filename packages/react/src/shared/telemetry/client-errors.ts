// The clip name is the secret, and an error's message can quote anything (a JSON parse error
// quotes the text it read): an error leaves the page only as a report holding neither.
import { errorType, stackFrames } from "@copypaste/logger/exception";
import { siteRoot } from "#/shared/config";
import { reportedUrl } from "./reported-url";

/**
 * Where an error was caught: a page's error boundary, the root's, a clip screen's, live sync's
 * setup on the host (`LiveSyncSetupError`), or none.
 */
export type ClientErrorSource = "page" | "root" | "clip-screen" | "live-sync" | "uncaught";

/**
 * An error as the page reports it: never its message, nor a URL that names the clip. Fields are
 * named as OpenTelemetry names an exception's.
 */
export type ClientErrorReport = {
  source: ClientErrorSource;
  /** `errorType`'s: the error's code, else its name (`TypeError`), else `_OTHER`. */
  "error.type": string;
  /** The stack's frames alone, the page's own URL in them as `reportedUrl`; null without one. */
  "exception.stacktrace": string | null;
  /** The ID React gives an error the server caught, which its `request_error` line carries. */
  "react.error.digest": string | null;
  /** The page's URL as a tracker may see it (`reportedUrl`). */
  "url.full": string;
};

export type ClientErrorReporter = (report: ClientErrorReport) => void;

let current: { reporter: ClientErrorReporter; basePath: string } | null = null;

/**
 * Sends every error the app's pages catch to `reporter`, as a `ClientErrorReport`, the app being
 * mounted under `basePath` (`ClientConfig.basePath`); null stops them. A host calls it once, in
 * its `instrumentation-client.ts`.
 */
export function setClientErrorReporter(
  reporter: ClientErrorReporter | null,
  { basePath }: { basePath: string } = { basePath: "" },
): void {
  current = reporter ? { reporter, basePath } : null;
}

/**
 * `error`'s frames alone (`stackFrames`), the page's URL in them, whole (Firefox keeps its hash),
 * without its hash or without its query too, written as `reported`; null when it has none.
 */
function frames(error: Error, reported: string): string | null {
  if (typeof error.stack !== "string") return null;
  const kept = stackFrames(error.stack, error.message);
  if (kept === null) return null;
  const withQuery = `${location.origin}${location.pathname}${location.search}`;
  const page = `${location.origin}${location.pathname}`;
  return kept
    .replaceAll(location.href, reported)
    .replaceAll(withQuery, reported)
    .replaceAll(page, reported);
}

/** `error`, caught at `source`, as the page reports it. */
export function clientErrorReport(
  error: unknown,
  source: ClientErrorSource,
  basePath: string,
): ClientErrorReport {
  const url = reportedUrl(location.href, basePath);
  const digest =
    typeof error === "object" && error !== null && "digest" in error ? error.digest : null;
  return {
    source,
    "error.type": errorType(error),
    "exception.stacktrace": error instanceof Error ? frames(error, url) : null,
    "react.error.digest": typeof digest === "string" ? digest : null,
    "url.full": url,
  };
}

/**
 * Reports `error`, caught at `source`, to the host's reporter, if it set one. A reporter that
 * throws is reported to the browser (`reportError`) rather than breaking the page it reports on.
 */
export function reportClientError(error: unknown, source: ClientErrorSource): void {
  if (current === null) return;
  try {
    current.reporter(clientErrorReport(error, source, current.basePath));
  } catch (failure) {
    globalThis.reportError(failure);
  }
}

/** Whether `pathname` is one of the app's pages, not the host's own: any, at the root. */
const isAppPage = (pathname: string, basePath: string) =>
  pathname === siteRoot(basePath) || pathname.startsWith(`${basePath}/`);

/**
 * Reports each error no boundary caught (`uncaught`) on the app's pages, thrown or rejected;
 * answers what stops it. A host whose tracker hears them already leaves it off.
 */
export function reportUncaughtErrors(): () => void {
  const onError = (event: ErrorEvent) => uncaught(event.error);
  const onRejection = (event: PromiseRejectionEvent) => uncaught(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

function uncaught(error: unknown) {
  if (current !== null && isAppPage(location.pathname, current.basePath)) {
    reportClientError(error, "uncaught");
  }
}
