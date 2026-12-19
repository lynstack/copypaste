// The clip name is the secret, and an error's message can quote anything (a JSON parse error
// quotes the text it read): an error leaves the page only as a report holding neither.
import { reportedFrameUrl, reportedUrl } from "@copypaste/core/reported-url";
import { errorType, stackFrames } from "@copypaste/logger/exception";
import { siteRoot } from "#/shared/config";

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
  /** The stack's frames alone, each URL of the page's origin as `reportedFrameUrl`; or null. */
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

// A URL in a stack frame, up to its line and column if it has them, then the frame's end (a ")",
// a space or the line's end): a typed path or hash can hold "(" and ")", which browsers leave
// unencoded. One inside another URL (`blob:https://…`) names no page, and is left whole.
const FRAME_URL = /(?<![\w:])(https?:\/\/\S+?)(:\d+:\d+)?(?=\)?(?:\s|$))/gm;

/**
 * `error`'s frames alone (`stackFrames`), each URL of the page's origin in them as
 * `reportedFrameUrl` reports it: a frame can name the page by the URL it was loaded at, hash
 * included (Firefox, in an inline script's or eval's frame), though the page has changed its hash
 * since. Null when it has none.
 */
function frames(error: Error, basePath: string): string | null {
  if (typeof error.stack !== "string") return null;
  const kept = stackFrames(error.stack, error.message);
  if (kept === null) return null;
  return kept.replaceAll(FRAME_URL, (frame: string, url: string, position = "") =>
    URL.canParse(url) && new URL(url).origin === location.origin
      ? `${reportedFrameUrl(url, basePath)}${position}`
      : frame,
  );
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
    "exception.stacktrace": error instanceof Error ? frames(error, basePath) : null,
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
 * returns what stops it. A host whose tracker hears them already leaves it off.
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
