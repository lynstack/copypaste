import { memoryOwnerTokens } from "@copypaste/server/test-site";
import { runCli } from "../program.ts";
import { cliOnSite } from "./cli-site.ts";
import { ioDouble } from "./io-double.ts";

/** The site every run of `runOnSite` names with `--server`. */
export const RUN_SITE = "https://copy.example";

/**
 * Runs the CLI on `args` with `--server RUN_SITE`, every command on the test site (`cliOnSite`),
 * on `io`, keeping the owner tokens in `ownerTokens`; no live sync, and stopped at once by a
 * signal. Resolves with its exit code and what it wrote.
 */
export async function runOnSite(
  args: string[],
  { io = ioDouble(), ownerTokens = memoryOwnerTokens() } = {},
) {
  const code = await runCli(["node", "copypaste", "--server", RUN_SITE, ...args], io.io, {
    connect: (_server, asking) => cliOnSite(asking, undefined, ownerTokens),
    liveSync: async () => null,
    stopSignal: () => AbortSignal.abort(),
  });
  return { code, ...io.written };
}
