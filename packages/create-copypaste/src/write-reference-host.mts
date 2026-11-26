// `pnpm generate:host`: writes the reference host into the folder named, apps/host-next, from the
// generator's templates and REFERENCE_HOST. This workspace's alone: the published CLI has no
// such command, as a person's host is theirs once written.
import path from "node:path";
import { writeReferenceHost } from "./reference-host.ts";

try {
  const [named] = process.argv.slice(2);
  if (named === undefined) throw new Error("Usage: write-reference-host.mts <folder>");
  const folder = path.resolve(named);
  const written = writeReferenceHost(folder);
  process.stdout.write(
    written.length > 0 ? `Wrote ${written.join(", ")}\n` : `${folder} is up to date\n`,
  );
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
