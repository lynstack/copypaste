/**
 * What a log line may carry, named by OpenTelemetry's semantic conventions where one exists.
 * Never a clip name or clip content: clip names are secrets.
 */
export type LogAttributes = Readonly<Record<string, string | number | boolean | undefined>>;

/**
 * An error whose message the code wrote from what it holds itself (a setting's or a function's
 * name, a rule's message), never from a value it read or was given: the one kind of error whose
 * message a log line carries (`exceptionAttributes`). For a malformed setting or a database
 * that lacks what the code calls, which an operator fixes by its name.
 */
export class LoggableError extends Error {}

/**
 * A thrown value's attributes, never its message or text, which can quote a clip's name or
 * content: its `errorType`, and for an Error its name and its stack's frames alone
 * (`stackFrames`; unset when none is left, or its stack isn't text). A database error's
 * `details` are left out too. A `LoggableError` alone keeps its message, as `exception.message`.
 */
export function exceptionAttributes(error: unknown): LogAttributes {
  if (!(error instanceof Error)) return { "error.type": errorType(error) };
  const frames = typeof error.stack === "string" ? stackFrames(error.stack, error.message) : null;
  return {
    "exception.type": error.name,
    "exception.message": error instanceof LoggableError ? error.message : undefined,
    "exception.stacktrace": frames ?? undefined,
    "error.type": errorType(error),
  };
}

/** A thrown value's `code` (a database's SQLSTATE) when it is text and not empty; else null. */
export function errorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  return typeof error.code === "string" && error.code !== "" ? error.code : null;
}

/**
 * A failed operation's `error.type`, as OpenTelemetry names it on a span: the error's code, else
 * an Error's name, else `_OTHER`. Never its message, which can quote a clip's name or content.
 */
export const errorType = (error: unknown): string =>
  errorCode(error) ?? (error instanceof Error ? error.name : "_OTHER");

// V8 writes a frame as "    at fn (url:1:2)", under a header holding the error's message.
const V8_FRAME = /^\s+at /;
// Firefox and Safari write one as "fn@url:1:2", with no header. Tried from the first "@" past the
// line's last \r, U+2028 or U+2029, which `.` can't cross: a line of many "@" is read once.
const BARE_FRAME = /(?:^|[\r\u2028\u2029])[^@\r\u2028\u2029]*@.*:\d+:\d+$/;

/**
 * A stack's frames alone, for what may not carry an error's message; null when none is left.
 * `message` (as `String` writes it) is cut first where V8's header holds it, so no line of it
 * stays as a frame. A stack with a V8 frame keeps only those; any other, its `fn@url:1:2` lines.
 * Text can't tell a frame from a message line like one (`    at …`, or `a@b:1:2` in a stack
 * with no V8 frame) once the message changed after the stack was written: that line stays.
 */
export function stackFrames(stack: string, message: unknown): string | null {
  const lines = headerCut(stack, String(message)).split("\n");
  const frame = lines.some((line) => V8_FRAME.test(line)) ? V8_FRAME : BARE_FRAME;
  const frames = lines.filter((line) => frame.test(line));
  return frames.length === 0 ? null : frames.join("\n");
}

/**
 * `stack` without `message` where V8's header (`Name: message`, or the message alone) holds it:
 * from the first line's start or past one of its `: `, to a line's end. The message's first line
 * then ends where the stack's does, so only one start is compared.
 */
function headerCut(stack: string, message: string): string {
  const start = firstLineEnd(stack) - firstLineEnd(message);
  const end = start + message.length;
  const afterHeader = start === 0 || (start >= 2 && stack.startsWith(": ", start - 2));
  const endsLine = end === stack.length || stack[end] === "\n";
  const held = afterHeader && endsLine && stack.startsWith(message, start);
  return held ? stack.slice(0, start) + stack.slice(end) : stack;
}

/** Where `text`'s first line ends: its first `\n`, else its length. */
function firstLineEnd(text: string): number {
  const at = text.indexOf("\n");
  return at === -1 ? text.length : at;
}
