import { statSync } from "node:fs";
import { CliError } from "../cli-error.ts";
import { printable } from "../terminal.ts";
import type { CommandContext, OnClip } from "./context.ts";

/** Whether `arg` names a file here. */
const isFile = (arg: string) => statSync(arg, { throwIfNoEntry: false })?.isFile() === true;

/**
 * The clip `arg` names for `put` or `append` (`on`). When it names none but is a file, which
 * says the clip's name was left out, the usage error says how to name both, or, for `put`, to
 * pipe the file into a new clip.
 */
export function onTextClip(
  on: CommandContext["on"],
  arg: string,
  command: "put" | "append",
): OnClip {
  try {
    return on(arg);
  } catch (err) {
    if (!(err instanceof CliError && err.kind === "usage" && isFile(arg))) throw err;
    const file = printable(arg);
    const named = `copypaste ${command} <clip> ${file}`;
    const how = command === "put" ? `${named}, or for a new clip: copypaste put < ${file}` : named;
    throw new CliError(
      "usage",
      `${file} is a file, not a clip's name. Name the clip first: ${how}.`,
    );
  }
}
