// `pnpm check:release`, which `pnpm release:pack` and `@lynstack/copypaste`'s `prepublishOnly` run:
// fails unless RELEASED_MIGRATIONS lists every migration the release holds, each as its file holds
// it now.
import { notAsReleased, RELEASED_MIGRATIONS } from "./migration-files.ts";

const problems = notAsReleased(RELEASED_MIGRATIONS);
if (problems.length > 0) {
  process.stderr.write(`${problems.join("\n")}\n`);
  process.exitCode = 1;
}
