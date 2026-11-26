import type { Command } from "commander";
import { watchClip } from "../watch.ts";
import type { CommandContext } from "./context.ts";

/** `watch <clip>`: writes a clip's text each time it changes, until stopped. */
export function addWatch(program: Command, { deps, on, json }: CommandContext) {
  program
    .command("watch")
    .description("write a clip's text each time it changes, until stopped (Ctrl-C)")
    .argument("<clip>", "the clip's name or link")
    .action(async (arg: string) => {
      const { cli, slug } = on(arg);
      const liveSync = await deps.liveSync(cli);
      await watchClip(cli, slug, { liveSync, signal: deps.stopSignal(), json: json() });
    });
}
