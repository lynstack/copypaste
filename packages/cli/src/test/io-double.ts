import { CliError } from "../cli-error.ts";
import type { CliIo } from "../cli-io.ts";
import { NO_CLIPBOARD } from "../desktop.ts";

/** Where `asked` notes standard input was read, among the questions, in order. */
export const STDIN_READ = "(standard input read)";

/**
 * A process's io for a test: what it writes is kept, its stdin is `stdin`, and the person at
 * the terminal (when `interactive`) answers each question from `answers`, in order. `asked`
 * lists the questions and, as `STDIN_READ`, when standard input was read.
 */
export function ioDouble({
  env = {},
  stdin = "",
  interactive = false,
  answers = [],
  clipboard = "",
  noClipboard = false,
}: {
  env?: Record<string, string>;
  /** Standard input: text, as UTF-8, or bytes. */
  stdin?: string | Uint8Array;
  interactive?: boolean;
  answers?: string[];
  /** What the clipboard holds to begin with. */
  clipboard?: string;
  /** Whether copying fails, as with no clipboard tool installed. */
  noClipboard?: boolean;
} = {}) {
  const written = {
    stdout: "",
    stderr: "",
    asked: [] as string[],
    /** What the clipboard holds now. */
    clipboard,
    /** The links opened in the browser, in order. */
    opened: [] as string[],
  };
  const answer = (question: string) => {
    written.asked.push(question);
    return Promise.resolve(answers.shift() ?? "");
  };
  const io: CliIo = {
    env,
    stdout: (text) => void (written.stdout += text),
    stderr: (text) => void (written.stderr += text),
    readStdin: () => {
      written.asked.push(STDIN_READ);
      return Promise.resolve(typeof stdin === "string" ? new TextEncoder().encode(stdin) : stdin);
    },
    interactive,
    askSecret: answer,
    confirm: async (question) => /^y/i.test(await answer(question)),
    desktop: {
      copy: async (text) => {
        if (noClipboard) throw new CliError("usage", NO_CLIPBOARD);
        written.clipboard = text;
      },
      paste: async () => written.clipboard,
      open: async (url) => void written.opened.push(url),
    },
  };
  return { io, written };
}
