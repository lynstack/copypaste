import { Argument, type Command } from "commander";
import { type CliConfig, readConfig, writeConfig } from "../config-file.ts";
import { configFolder, serverUrl } from "../settings.ts";
import type { CommandContext } from "./context.ts";

type ConfigKey = keyof CliConfig;

/** Each setting `copypaste config` keeps, by its key: what it means, and its value as kept. */
const CONFIG_KEYS: Record<ConfigKey, { description: string; parse: (value: string) => string }> = {
  server: {
    description: "the site a bare clip name is on, after --server, a link's and COPYPASTE_URL",
    parse: (value) => serverUrl(value, {}),
  },
};

const KEYS = Object.keys(CONFIG_KEYS) as ConfigKey[];

/** `config`: shows the CLI's settings, or one; sets or unsets one. */
export function addConfig(program: Command, { io, result }: CommandContext) {
  const folder = () => configFolder(io.env);
  const keyHelp = KEYS.map((key) => `${key}: ${CONFIG_KEYS[key].description}`).join("; ");
  /** A setting's key, one of `KEYS`, which completion offers too. */
  const keyArgument = () => new Argument("<key>", keyHelp).choices(KEYS);
  const config = program
    .command("config")
    .description("show or change the CLI's settings, kept in its config folder");

  config
    .command("list", { isDefault: true })
    .description("show every setting that is set, one key=value per line")
    .action(() => {
      const kept = readConfig(folder());
      const lines = KEYS.flatMap((key) => (kept[key] === undefined ? [] : `${key}=${kept[key]}\n`));
      result(kept, lines.join(""));
    });

  config
    .command("get")
    .description("show a setting's value; nothing when it isn't set")
    .addArgument(keyArgument())
    .action((key: ConfigKey) => {
      const value = readConfig(folder())[key] ?? null;
      result({ key, value }, value === null ? "" : `${value}\n`);
    });

  config
    .command("set")
    .description("set a setting")
    .addArgument(keyArgument())
    .argument("<value>", "its value")
    .action((key: ConfigKey, given: string) => {
      const value = CONFIG_KEYS[key].parse(given);
      writeConfig(folder(), { ...readConfig(folder()), [key]: value });
      result({ key, value }, "");
      io.stderr(`Set ${key} to ${value}.\n`);
    });

  config
    .command("unset")
    .description("unset a setting")
    .addArgument(keyArgument())
    .action((key: ConfigKey) => {
      const { [key]: _unset, ...kept } = readConfig(folder());
      writeConfig(folder(), kept);
      result({ key, value: null }, "");
      io.stderr(`Unset ${key}.\n`);
    });
}
