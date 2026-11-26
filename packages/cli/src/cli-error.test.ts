import { readFile } from "node:fs/promises";
import { ApiError } from "@copypaste/client/api";
import { describe, expect, it } from "vitest";
import { CLI_CODES, CliError, EXIT_CODES, failureOf, NOT_A_SITE } from "./cli-error.ts";
import { apiFailureWords, REFUSAL_WORDS } from "./failure-words.ts";

describe("failureOf", () => {
  it.each([
    [new CliError("usage", "Bad name."), { kind: "usage", code: "usage", message: "Bad name." }],
    [
      new CliError("refused", "Too big.", "tooLarge"),
      { kind: "refused", code: "tooLarge", message: "Too big." },
    ],
    [
      new ApiError(404, "refused", { code: "notFound" }),
      { kind: "notFound", code: "notFound", message: REFUSAL_WORDS.notFound },
    ],
    [
      new ApiError(404, "refused", { code: "fileNotFound" }),
      { kind: "notFound", code: "fileNotFound", message: REFUSAL_WORDS.fileNotFound },
    ],
    [new ApiError(404, "refused"), { kind: "usage", code: "notASite", message: NOT_A_SITE }],
    [
      new ApiError(404, "refused", { codeGiven: true }),
      { kind: "failed", code: "refused", message: "The site refused this (error 404)." },
    ],
    [
      new ApiError(404, "storage"),
      {
        kind: "failed",
        code: "storage",
        message: "File storage refused the file (error 404). Try again.",
      },
    ],
    [
      new ApiError(409, "refused", { code: "deniedDelete" }),
      { kind: "refused", code: "deniedDelete", message: REFUSAL_WORDS.deniedDelete },
    ],
    [
      new ApiError(0, "offline"),
      { kind: "offline", code: "offline", message: apiFailureWords(new ApiError(0, "offline")) },
    ],
    [
      new ApiError(503, "refused"),
      {
        kind: "offline",
        code: "serverError",
        message: "The site had a problem (error 503). Try again later.",
      },
    ],
    [
      new ApiError(429, "refused"),
      {
        kind: "offline",
        code: "rateLimited",
        message: "The site is getting too many requests. Try again later.",
      },
    ],
    [
      new ApiError(408, "refused"),
      { kind: "offline", code: "timedOut", message: "The site refused this (error 408)." },
    ],
    [
      new ApiError(408, "timedOut"),
      {
        kind: "offline",
        code: "timedOut",
        message: apiFailureWords(new ApiError(408, "timedOut")),
      },
    ],
    [
      new ApiError(503, "storage"),
      {
        kind: "offline",
        code: "storage",
        message: apiFailureWords(new ApiError(503, "storage")),
      },
    ],
    [
      new ApiError(400, "refused"),
      { kind: "failed", code: "refused", message: "The site refused this (error 400)." },
    ],
    [new Error("boom"), { kind: "failed", code: "failed", message: "boom" }],
    ["boom", { kind: "failed", code: "failed", message: "boom" }],
  ])("tells %s as %j", (err, failure) => {
    expect(failureOf(err)).toEqual(failure);
  });

  it("names every code the README lists, in its words", async () => {
    const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
    const table = readme.slice(readme.indexOf("| `code`")).split("\n\n")[0] ?? "";
    const rows = [...table.matchAll(/^\| `(\w+)` +\| (.+?) +\|$/gm)].slice(1);
    expect(rows.map(([, code, words]) => [code, words])).toEqual(Object.entries(CLI_CODES));
  });

  it("gives each kind an exit code of its own, none 0", () => {
    const codes = Object.values(EXIT_CODES);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).not.toContain(0);
  });
});
