import { EXIT_CODES, STOP_SIGNALS } from "./cli-error.ts";

/** The widest a line of the help may be: a terminal's default width. */
export const HELP_WIDTH = 80;

/** Each exit code and its kind, wrapped to `HELP_WIDTH` after a two-space indent. */
function exitCodeLines(): string {
  const entries = [
    "0 done",
    ...Object.entries(EXIT_CODES).map(([kind, code]) => `${code} ${kind}`),
    `${STOP_SIGNALS.SIGTERM} stopped`,
  ];
  const lines = [""];
  for (const [i, entry] of entries.entries()) {
    const word = i < entries.length - 1 ? `${entry},` : entry;
    const line = lines.length - 1;
    const joined = lines[line] ? `${lines[line]} ${word}` : word;
    if (`  ${joined}`.length <= HELP_WIDTH) lines[line] = joined;
    else lines.push(word);
  }
  return lines.map((line) => `  ${line}`).join("\n");
}

/** What `--help` says after the commands and options: examples, settings and exit codes. */
export const HELP_AFTER = `
Examples:
  echo "hello" | copypaste put       put it in a new clip; print the link
  copypaste put my-notes notes.md    put a file's text in the clip my-notes
  copypaste get https://copy.example/clip#my-notes
                                     the site is taken from a link
  copypaste get my-notes --json      {"slug","url","text","encrypted",...}
  copypaste append my-notes - < more.txt
                                     add standard input at the end
  copypaste watch my-notes --json    one JSON line each time it changes
  copypaste put --paste --copy       the clipboard into a new clip, its link
                                     copied back

Settings:
  COPYPASTE_URL            the site, unless --server or a link names it; over
                           the server setting (copypaste config set server)
  COPYPASTE_PASSPHRASE     an encrypted clip's passphrase; asked otherwise
  COPYPASTE_SITE_PASSWORD  the password of the default site, if it is locked;
                           asked otherwise
  XDG_CONFIG_HOME          where settings, owner tokens and site passes live

Without a terminal, or with --no-input, nothing is asked: pass --reveal or
--yes to agree to a deletion, and set COPYPASTE_PASSPHRASE for an encrypted
clip and COPYPASTE_SITE_PASSWORD for a locked site.

Exit codes:
${exitCodeLines()}
With --json, a failure is {"error":{"kind","code","message"}} on stderr.
`;
