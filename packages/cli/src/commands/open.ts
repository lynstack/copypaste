import type { Command } from "commander";
import type { CommandContext } from "./context.ts";

/** `open <clip>`: opens the clip's page in the browser. */
export function addOpen(program: Command, { io, on, result }: CommandContext) {
  program
    .command("open")
    .description("open a clip's page in the browser")
    .argument("<clip>", "the clip's name or link")
    .action(async (arg: string) => {
      const { slug, url } = on(arg);
      await io.desktop.open(url);
      result({ slug, url }, "");
    });
}
