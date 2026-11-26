import type { Command } from "commander";
import { removeClip } from "../writes.ts";
import type { CommandContext } from "./context.ts";

/** `rm <clip>`: deletes a clip for everyone, once agreed. */
export function addRm(program: Command, { io, on, json, result }: CommandContext) {
  program
    .command("rm")
    .description("delete a clip for everyone (a burn-after-read one: only where it was made)")
    .argument("<clip>", "the clip's name or link")
    .option("-y, --yes", "delete without asking")
    .action(async (arg: string, options: { yes?: boolean }) => {
      const { cli, slug } = on(arg);
      await removeClip(cli, slug, options.yes === true);
      if (json()) result({ slug, deleted: true }, "");
      else io.stderr("Deleted.\n");
    });
}
