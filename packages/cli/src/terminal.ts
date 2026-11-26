import { CliError } from "./cli-error.ts";

/** Whether the code point `code` is a C0 or C1 control character, or DEL. */
const isControl = (code: number) => code < 0x20 || (code >= 0x7f && code <= 0x9f);

/** `text` with each character `replaced` says, "?" in its place. */
const replacing = (text: string, replaced: (char: string) => boolean) =>
  Array.from(text, (char) => (replaced(char) ? "?" : char)).join("");

/**
 * `name` as a terminal may show it on one line: its control characters (escape sequences that
 * could rewrite the screen) each as "?". JSON escapes them on its own.
 */
export const printable = (name: string) =>
  replacing(name, (char) => isControl(char.codePointAt(0) ?? 0));

/** The control characters text keeps on a terminal: its lines and tabs. */
const KEPT_ON_TERMINAL = new Set(["\n", "\t"]);

/**
 * `text` as a terminal may show it: as `printable`, but keeping its lines (a CRLF as a line) and
 * tabs. A clip's text is anyone's with its link, and an escape sequence in it could rewrite the
 * screen, set the clipboard (OSC 52) or the window's title.
 */
export const forTerminal = (text: string) =>
  replacing(text.replaceAll("\r\n", "\n"), (char) => {
    return !KEPT_ON_TERMINAL.has(char) && isControl(char.codePointAt(0) ?? 0);
  });

/**
 * What writes to standard output: `text` as it is into a pipe or a file, which keep a clip's
 * text whole, but `forTerminal` onto a terminal.
 */
export const stdoutWriter =
  (stdout: { isTTY?: boolean; write: (text: string) => unknown }) => (text: string) =>
    void stdout.write(stdout.isTTY ? forTerminal(text) : text);

/** The stream a terminal question reads from: standard input, which a test stands in for. */
export type TerminalInput = {
  on: (event: "data", listener: (chunk: Buffer | string) => void) => unknown;
  off: (event: "data", listener: (chunk: Buffer | string) => void) => unknown;
  resume: () => unknown;
  pause: () => unknown;
  /** Absent when the stream isn't a terminal. */
  setRawMode?: (raw: boolean) => unknown;
};

/** What ends a line typed in raw mode, takes back a character, or cancels. */
const ENTER = new Set(["\r", "\n", "\u0004"]);
const BACKSPACE = new Set(["\u007f", "\b"]);
const CANCEL = "\u0003";

/**
 * Asks `question` on `output` and reads a line from `input` without echoing it: in raw mode,
 * Backspace taking back a character and Ctrl-C rejecting. Restores the terminal either way.
 */
export function askHidden(
  input: TerminalInput,
  output: { write: (text: string) => unknown },
  question: string,
): Promise<string> {
  output.write(question);
  return new Promise((resolve, reject) => {
    let typed = "";
    const finish = (end: () => void) => {
      input.off("data", onData);
      input.setRawMode?.(false);
      input.pause();
      output.write("\n");
      end();
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of String(chunk)) {
        if (ENTER.has(char)) return finish(() => resolve(typed));
        if (char === CANCEL) return finish(() => reject(new CliError("cancelled", "Cancelled.")));
        typed = BACKSPACE.has(char) ? typed.slice(0, -1) : typed + char;
      }
    };
    input.setRawMode?.(true);
    input.on("data", onData);
    input.resume();
  });
}

/** Whether `answer` to a yes-or-no question says yes. */
export const saysYes = (answer: string) => /^y(es)?$/i.test(answer.trim());
