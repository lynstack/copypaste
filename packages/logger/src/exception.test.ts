import { fastestInTurn } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { errorCode, errorType, stackFrames } from "./exception.ts";

/**
 * How many times slower than a stack of as many short lines a hostile one may be read: linear
 * reads measure up to 2, quadratic ones past 100.
 */
const HOSTILE_SLOWER_AT_MOST = 20;

class CodedError extends Error {
  override name = "DbError";
  readonly code: unknown;
  constructor(code: unknown) {
    super("refused");
    this.code = code;
  }
}

describe("errorCode and errorType", () => {
  it.each([
    { case: "an error with a code", error: new CodedError("PT409"), code: "PT409", type: "PT409" },
    { case: "an error with an empty code", error: new CodedError(""), code: null, type: "DbError" },
    {
      case: "an error whose code isn't text",
      error: new CodedError(42),
      code: null,
      type: "DbError",
    },
    { case: "an Error", error: new TypeError("x"), code: null, type: "TypeError" },
    { case: "an object with a code", error: { code: "23505" }, code: "23505", type: "23505" },
    { case: "a string", error: "boom", code: null, type: "_OTHER" },
    { case: "null", error: null, code: null, type: "_OTHER" },
  ])("names $case by $type", ({ error, code, type }) => {
    expect(errorCode(error)).toBe(code);
    expect(errorType(error)).toBe(type);
  });
});

describe("stackFrames", () => {
  const V8 = ["    at render (/app/page.js:1:2)", "    at run (node:internal:3:4)"];
  const BARE = ["load@https://site.test/_next/app.js:12:345", "run@https://site.test/a:3:4"];

  it.each([
    { case: "V8's frames, its header dropped", stack: ["TypeError: x", ...V8], message: "x" },
    { case: "Firefox's frames, which have no header", stack: BARE, message: "x", frames: BARE },
    {
      case: "Firefox's frames holding the message, uncut",
      stack: BARE,
      message: "a",
      frames: BARE,
    },
    {
      case: "a message written over several lines, one like a frame",
      stack: ["Error: a", "    at secret (clip)", ...V8],
      message: "a\n    at secret (clip)",
    },
    {
      case: "a header naming no error, a message like a frame",
      stack: ["a\n    at secret (clip)", ...V8],
      message: "a\n    at secret (clip)",
    },
    {
      case: "a header like a Firefox frame, over V8's frames",
      stack: ["Error: a@b.js:1:2", ...V8],
      message: "changed since",
    },
    {
      case: "a header like a Firefox frame, with no frame",
      stack: ["Error: a@b.js:1:2"],
      message: "a@b.js:1:2",
      frames: null,
    },
    {
      case: "a message that isn't text, by its text",
      stack: ["Error: a@b.js:1:2"],
      message: ["a@b.js:1:2"],
      frames: null,
    },
    {
      case: "a message that isn't the header's end, uncut",
      stack: ["Error: a@b.js:1:2"],
      message: "a@b.js:1",
      frames: ["Error: a@b.js:1:2"],
    },
    {
      case: "a message holding the header's separator",
      stack: ["Error: a: b@c.js:1:2"],
      message: "a: b@c.js:1:2",
      frames: null,
    },
    {
      case: "a name holding the header's separator, a message like a frame",
      stack: ["X: Y: a", "    at secret (clip)", ...V8],
      message: "a\n    at secret (clip)",
    },
    {
      case: "a frame ending with the message, uncut",
      stack: ["fa@b.js:1:2"],
      message: "a@b.js:1:2",
      frames: ["fa@b.js:1:2"],
    },
    {
      case: "a header with a frame's words in it, over V8's frames",
      stack: ["Error: stuck at start", ...V8],
      message: "changed since",
    },
    {
      case: "a header with a Firefox frame's place in it, with no frame",
      stack: ["Error: a@b.js:1:2 failed"],
      message: "changed since",
      frames: null,
    },
    {
      case: "a message starting inside a header with no separator, uncut",
      stack: ["Error", "fn: a@b.js:1:2"],
      message: "r\nfn: a@b.js:1:2",
      frames: ["fn: a@b.js:1:2"],
    },
    {
      case: "a message past the first line, uncut",
      stack: ["Error", "fn: a@b.js:1:2"],
      message: "a@b.js:1:2",
      frames: ["fn: a@b.js:1:2"],
    },
    {
      case: "a line that is no frame, past the frames",
      stack: ["Error: x", ...V8, "Caused by: y"],
      message: "x",
    },
    { case: "no message", stack: ["Error", ...V8], message: "" },
    { case: "no frame", stack: ["Error: x"], message: "x", frames: null },
    {
      case: "a header of `: ` alone, cut before a message like a Firefox frame",
      stack: [": a@b.js:1:2"],
      message: "a@b.js:1:2",
      frames: null,
    },
    {
      case: "a message one past a header's start, uncut",
      stack: [": a@b.js:1:2"],
      message: " a@b.js:1:2",
      frames: [": a@b.js:1:2"],
    },
    {
      case: "a message that stops inside a line, uncut",
      stack: ["E: x", "a@b.js:1:2"],
      message: "x\na@b.js:1",
      frames: ["a@b.js:1:2"],
    },
    {
      case: "a Firefox frame past a \\r, which `.` doesn't cross",
      stack: ["a@b:1:2 \rfn@a.js:1:2"],
      message: "",
      frames: ["a@b:1:2 \rfn@a.js:1:2"],
    },
    {
      case: "frames that hold a short message",
      stack: ["Error: a", "    at load (/app/a.js:1:2)"],
      message: "a",
      frames: ["    at load (/app/a.js:1:2)"],
    },
  ])("keeps $case", ({ stack, message, frames = V8 }) => {
    expect(stackFrames(stack.join("\n"), message)).toBe(frames === null ? null : frames.join("\n"));
  });

  it.each([
    { case: "a line of many @", stack: "@".repeat(20_000), message: "" },
    {
      case: "a first line of many `: ` the message starts at",
      stack: ": ".repeat(20_000),
      message: ": ".repeat(10_000),
    },
    {
      case: "a first line of many `: ` over as many line ends",
      stack: `x${": ".repeat(10_000)}${"\n".repeat(20_004)}`,
      message: ": ".repeat(10_000),
    },
  ])("reads $case in linear time", ({ stack, message }) => {
    const plain = "x\n".repeat(Math.ceil(stack.length / 2));
    // Compared with a plain stack read in turn, so a machine busy with other tests slows both.
    const { ms, baselineMs } = fastestInTurn(
      () => stackFrames(stack, message),
      () => stackFrames(plain, message),
    );
    expect(ms).toBeLessThan(HOSTILE_SLOWER_AT_MOST * baselineMs);
  });
});
