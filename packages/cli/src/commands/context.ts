import type { LiveSyncSettings } from "@copypaste/protocol/api";
import type { CliIo } from "../cli-io.ts";
import type { ClipTarget, HolderTarget } from "../clip-target.ts";
import type { Cli } from "../clips.ts";

/** What the CLI runs on, given the site it talks to. */
export type CliDeps = {
  /** The API's client and sealing for `server`, keeping owner tokens where the CLI does. */
  connect: (server: string, io: CliIo) => Cli;
  /** The site's live sync, asked through `cli`; null when it has none a client can reach. */
  liveSync: (cli: Cli) => Promise<LiveSyncSettings | null>;
  /**
   * Claims Ctrl-C and SIGTERM for the command, which stops itself (`watch`) when the signal
   * aborts; any other command is ended by either at once.
   */
  stopSignal: () => AbortSignal;
};

/** A clip a command names, with its link, and the CLI on its site. */
export type OnClip = ClipTarget & { url: string; cli: Cli };

/**
 * A clip a command names by its name, or by a read-only or write-only link of it, and the CLI on
 * its site.
 */
type OnAnyClip =
  ({ form: "named" } & OnClip) | ({ form: "holder" } & HolderTarget & { url: string; cli: Cli });

/** What every command is handed by the program: its io, its deps and the global options. */
export type CommandContext = {
  io: CliIo;
  deps: CliDeps;
  /** Whether `--json` was given. */
  json: () => boolean;
  /** The clip `arg` names (`clipTarget`), and the CLI on its site, asking only when allowed. */
  on: (arg: string) => OnClip;
  /**
   * As `on`, of a clip `arg` names by its name, or by a read-only or write-only link
   * (`anyTarget`).
   */
  onAny: (arg: string) => OnAnyClip;
  /** Writes a command's result: as JSON with `--json`, else as `text`. */
  result: (json: object, text: string) => void;
};
