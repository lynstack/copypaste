// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  clientErrorReport,
  reportClientError,
  reportUncaughtErrors,
  setClientErrorReporter,
  type ClientErrorReport,
} from "./client-errors";

const SECRET = "secret-clip-name";
const WORDS = "Unexpected token 'h', \"hello there\" is not valid JSON";

/** Opens `path` of the page's origin, as the address bar would. */
const openPage = (path: string) => window.history.replaceState(null, "", path);

/** An error of `name` with `message`, thrown at `frames` under V8's header. */
function errorAt(name: string, message: string, frames: string[]): Error {
  const error = new Error(message);
  error.name = name;
  error.stack = [`${name}: ${message}`, ...frames].join("\n");
  return error;
}

/** Runs `run` with `reporter` set for the app under `basePath`, then unset. */
function withReporter(basePath: string, run: (reports: ClientErrorReport[]) => void) {
  const reports: ClientErrorReport[] = [];
  setClientErrorReporter((report) => reports.push(report), { basePath });
  try {
    run(reports);
  } finally {
    setClientErrorReporter(null);
  }
}

describe("clientErrorReport", () => {
  // The page is opened at `/clip?x=1#${SECRET}`: a frame names it whole, with its query or
  // without (V8 drops the hash, Firefox keeps it in an inline script's or eval's frame).
  const APP_JS = "/_next/static/chunks/app.js";
  it.each([
    {
      case: "V8's, under a message with a line like a frame",
      message: (page: string) => `${WORDS}\n    at eval (${page}:9:9)`,
      header: true,
      query: "?x=1",
      frames: (page: string, query: string) => [
        `    at parse (${location.origin}${APP_JS}:1:200)`,
        `    at eval (${page}${query}:3:4)`,
        `    at <anonymous> (${page}:5:6)`,
      ],
    },
    {
      case: "Firefox's, under a message naming part of the clip",
      message: () => SECRET.slice(0, 6),
      header: false,
      query: `?x=1#${SECRET}`,
      frames: (page: string, query: string) => [
        `parse@${location.origin}${APP_JS}:1:200`,
        `eval@${page}${query}:3:4`,
        `@${page}:5:6`,
      ],
    },
  ])(
    "reports an error's type and $case frames, never its message nor the clip's URL",
    ({ message, header, query, frames }) => {
      openPage(`/clip?x=1#${SECRET}`);
      const page = `${location.origin}/clip`;
      const error = new SyntaxError(message(page));
      const thrownAt = frames(page, query);
      error.stack = (header ? [`SyntaxError: ${error.message}`, ...thrownAt] : thrownAt).join("\n");
      expect(clientErrorReport(error, "clip-screen", "")).toEqual({
        source: "clip-screen",
        "error.type": "SyntaxError",
        "exception.stacktrace": frames(`${location.origin}/clip`, "").join("\n"),
        "react.error.digest": null,
        "url.full": `${location.origin}/clip`,
      });
    },
  );

  it("reports a page the app doesn't serve as not found, in its URL and its frames", () => {
    openPage(`/paste/${SECRET}?x=1`);
    const error = errorAt("Error", "x", [
      `    at eval (${location.origin}/paste/${SECRET}?x=1:3:4)`,
    ]);
    expect(clientErrorReport(error, "page", "/paste")).toMatchObject({
      "exception.stacktrace": `    at eval (${location.origin}/paste/not-found:3:4)`,
      "url.full": `${location.origin}/paste/not-found`,
    });
  });

  it("reports a frame's page without the hash it was loaded at, which the page has changed since", () => {
    openPage("/clip#another-clip");
    const error = errorAt("Error", "x", [`eval@${location.origin}/clip#${SECRET}.k1abc:3:4`]);
    expect(clientErrorReport(error, "page", "")["exception.stacktrace"]).toBe(
      `eval@${location.origin}/clip:3:4`,
    );
  });

  it("keeps the frames of the app's build files below its base path", () => {
    openPage(`/paste/clip#${SECRET}`);
    const chunk = `    at f (${location.origin}/paste/_next/static/chunks/app.js:1:200)`;
    expect(clientErrorReport(errorAt("Error", "x", [chunk]), "page", "/paste")).toMatchObject({
      "exception.stacktrace": chunk,
    });
  });

  it("reports the page in a frame naming it before an eval's position", () => {
    openPage("/clip");
    const error = errorAt("Error", "x", [
      `eval@${location.origin}/clip#${SECRET} line 2 > eval:1:5`,
    ]);
    expect(clientErrorReport(error, "page", "")["exception.stacktrace"]).toBe(
      `eval@${location.origin}/clip line 2 > eval:1:5`,
    );
  });

  it.each([
    ["V8's", (url: string) => `    at f (${url}:1:2)`],
    ["Firefox's", (url: string) => `f@${url}:1:2`],
  ])("reports %s frame of a page whose path or hash holds parentheses whole", (_, frameAt) => {
    openPage("/clip");
    const error = errorAt("Error", "x", [
      frameAt(`${location.origin}/(${SECRET})`),
      frameAt(`${location.origin}/clip#ab(${SECRET})`),
    ]);
    expect(clientErrorReport(error, "page", "")["exception.stacktrace"]).toBe(
      [frameAt(`${location.origin}/not-found`), frameAt(`${location.origin}/clip`)].join("\n"),
    );
  });

  it("keeps a blob's frame, which names a worker, not a page", () => {
    openPage("/clip");
    const frame = `f@blob:${location.origin}/1234-abcd:3:4`;
    expect(
      clientErrorReport(errorAt("Error", "x", [frame]), "page", "")["exception.stacktrace"],
    ).toBe(frame);
  });

  it("keeps a frame of another origin as it is, its query included", () => {
    openPage("/clip");
    const cdn = "    at load (https://cdn.example.com/lib.js?v=2:1:2)";
    expect(
      clientErrorReport(errorAt("Error", "x", [cdn]), "page", "")["exception.stacktrace"],
    ).toBe(cdn);
  });

  it("names the app's page under its base path, and keeps its home page", () => {
    openPage(`/paste/clip#${SECRET}`);
    expect(clientErrorReport(new Error("x"), "page", "/paste")["url.full"]).toBe(
      `${location.origin}/paste/clip`,
    );
    openPage("/paste");
    expect(clientErrorReport(new Error("x"), "page", "/paste")["url.full"]).toBe(
      `${location.origin}/paste`,
    );
  });

  it.each([
    { case: "a string", error: WORDS, type: "_OTHER" },
    { case: "null", error: null, type: "_OTHER" },
    {
      case: "an Error with no stack",
      error: Object.assign(new RangeError("x"), { stack: undefined }),
      type: "RangeError",
    },
    {
      case: "an Error whose stack holds no frame",
      error: errorAt("Error", "x", []),
      type: "Error",
    },
  ])("reports $case with no stack", ({ error, type }) => {
    openPage("/");
    const report = clientErrorReport(error, "uncaught", "");
    expect(report).toMatchObject({ "error.type": type, "exception.stacktrace": null });
    expect(JSON.stringify(report)).not.toContain("hello there");
  });

  it("keeps the stack of an error with no message as it is, but the page's URL", () => {
    openPage("/");
    const error = errorAt("Error", "", ["    at run (app.js:1:2)"]);
    expect(clientErrorReport(error, "page", "")["exception.stacktrace"]).toBe(
      "    at run (app.js:1:2)",
    );
  });

  it.each([
    { digest: "123456", reported: "123456" },
    { digest: 42, reported: null },
  ])("reports the digest $digest of a server error as $reported", ({ digest, reported }) => {
    openPage("/");
    const error = Object.assign(new Error("x"), { digest });
    expect(clientErrorReport(error, "root", "")["react.error.digest"]).toBe(reported);
  });
});

describe("reportClientError", () => {
  it("reports nothing until a reporter is set, and nothing once it is unset", () => {
    openPage(`/${SECRET}`);
    const reporter = vi.fn();
    reportClientError(new Error("x"), "page");
    setClientErrorReporter(reporter);
    setClientErrorReporter(null);
    reportClientError(new Error("x"), "page");
    expect(reporter).not.toHaveBeenCalled();
  });

  it("sends the reporter each error's report, by the base path it was set with", () => {
    openPage(`/paste/clip#${SECRET}`);
    withReporter("/paste", (reports) => {
      const error = new TypeError("x");
      reportClientError(error, "page");
      expect(reports).toEqual([clientErrorReport(error, "page", "/paste")]);
      expect(reports[0]?.["url.full"]).toBe(`${location.origin}/paste/clip`);
    });
  });

  it("hands a reporter's own failure to the browser, and goes on", () => {
    openPage("/");
    const failure = new Error("tracker down");
    const reported = vi.spyOn(globalThis, "reportError").mockImplementation(() => {});
    setClientErrorReporter(() => {
      throw failure;
    });
    try {
      expect(() => reportClientError(new Error("x"), "page")).not.toThrow();
    } finally {
      setClientErrorReporter(null);
    }
    expect(reported).toHaveBeenCalledExactlyOnceWith(failure);
  });
});

describe("reportUncaughtErrors", () => {
  /** Throws `error` at the window, as the browser does, handled so the test run hears none. */
  const thrown = (error: unknown) => {
    window.addEventListener("error", (event) => event.preventDefault(), { once: true });
    window.dispatchEvent(new ErrorEvent("error", { error, cancelable: true }));
  };
  const rejected = (reason: unknown) => {
    const event = new Event("unhandledrejection");
    window.dispatchEvent(Object.assign(event, { reason }));
  };

  it("reports what is thrown or rejected on the app's pages, until stopped", () => {
    openPage(`/paste/${SECRET}`);
    withReporter("/paste", (reports) => {
      const stop = reportUncaughtErrors();
      thrown(new TypeError("a"));
      rejected(new RangeError("b"));
      stop();
      thrown(new Error("after"));
      expect(reports.map((report) => [report.source, report["error.type"]])).toEqual([
        ["uncaught", "TypeError"],
        ["uncaught", "RangeError"],
      ]);
    });
  });

  it.each([
    { path: "/paste", reported: 1 },
    { path: "/paste/x", reported: 1 },
    { path: "/pasted", reported: 0 },
    { path: "/en/about", reported: 0 },
  ])("reports on $path, below /paste, $reported", ({ path, reported }) => {
    openPage(path);
    withReporter("/paste", (reports) => {
      const stop = reportUncaughtErrors();
      thrown(new Error("x"));
      stop();
      expect(reports).toHaveLength(reported);
    });
  });

  it("reports on every page of an app at the root", () => {
    openPage("/en/about");
    withReporter("", (reports) => {
      const stop = reportUncaughtErrors();
      thrown(new Error("x"));
      stop();
      expect(reports).toHaveLength(1);
    });
  });

  it("reports nothing without a reporter", () => {
    openPage("/");
    const stop = reportUncaughtErrors();
    expect(() => thrown(new Error("x"))).not.toThrow();
    stop();
  });
});
