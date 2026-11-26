import type { Desktop } from "./desktop.ts";

/** What the CLI reads and writes outside itself; `main.mts` gives the process's, tests a double. */
export type CliIo = {
  /**
   * The environment: `COPYPASTE_URL`, `COPYPASTE_PASSPHRASE`, `COPYPASTE_SITE_PASSWORD`, and
   * where the config folder is (`XDG_CONFIG_HOME`, `HOME`).
   */
  env: Readonly<Record<string, string | undefined>>;
  /** Where a clip's text goes. */
  stdout: (text: string) => void;
  /** Where everything said to the person goes: progress, notes and errors. */
  stderr: (text: string) => void;
  /** All of standard input's bytes. */
  readStdin: () => Promise<Uint8Array>;
  /** Whether a person is at a terminal to answer questions; false in a script or a pipe. */
  interactive: boolean;
  /** Asks for a secret, not echoing what is typed. */
  askSecret: (question: string) => Promise<string>;
  /** Asks a yes-or-no question; anything but yes is no. */
  confirm: (question: string) => Promise<boolean>;
  /** The clipboard and the browser. */
  desktop: Desktop;
};
