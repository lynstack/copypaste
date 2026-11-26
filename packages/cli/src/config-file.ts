import { readFileSync } from "node:fs";
import path from "node:path";
import * as v from "valibot";
import { CliError } from "./cli-error.ts";
import { writePrivateFile } from "./private-file.ts";
import { printable } from "./terminal.ts";

/** The file in the CLI's config folder that holds what `copypaste config` sets. */
export const CONFIG_FILE = "config.json";

/** What `copypaste config` sets, each setting absent until set. */
const CliConfig = v.object({
  /** The site a bare clip name is on, after `--server` and `COPYPASTE_URL`. */
  server: v.optional(v.string()),
});
export type CliConfig = v.InferOutput<typeof CliConfig>;

/**
 * What the config file in `folder` sets; nothing when there is none. Throws, naming it, for a
 * file that can't be read or isn't one the CLI wrote, rather than run on half a setting.
 */
export function readConfig(folder: string): CliConfig {
  const file = path.join(folder, CONFIG_FILE);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return {};
    throw new CliError("failed", `Can't read ${printable(file)}.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const config = v.safeParse(CliConfig, parsed);
  if (config.success) return config.output;
  throw new CliError(
    "usage",
    `${printable(file)} isn't a config this CLI can read. Fix it, or delete it.`,
  );
}

/**
 * Writes `config` as the config file in `folder`, whole (`writePrivateFile`): no run reads it half
 * written. Throws, naming it, when it can't.
 */
export function writeConfig(folder: string, config: CliConfig): void {
  const file = path.join(folder, CONFIG_FILE);
  if (!writePrivateFile(file, `${JSON.stringify(config, null, 2)}\n`)) {
    throw new CliError("failed", `Can't write ${printable(file)}.`);
  }
}
