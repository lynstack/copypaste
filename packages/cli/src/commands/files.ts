import type { Command } from "commander";
import { listFiles } from "../files.ts";
import { printable } from "../terminal.ts";
import type { CommandContext } from "./context.ts";

/** `files <clip>`: lists a clip's files, one per line. */
export function addFiles(program: Command, { on, result }: CommandContext) {
  program
    .command("files")
    .description("list a clip's files: name and size in bytes, one per line")
    .argument("<clip>", "the clip's name or link")
    .action(async (arg: string) => {
      const { cli, slug } = on(arg);
      const files = await listFiles(cli, slug);
      result(
        { slug, files: files.map(({ name, mime, file }) => ({ name, mime, size: file.size })) },
        files.map(({ name, file }) => `${printable(name)}\t${file.size}\n`).join(""),
      );
    });
}
