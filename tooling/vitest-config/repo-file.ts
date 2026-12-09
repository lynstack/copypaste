import { readFileSync } from "node:fs";
import path from "node:path";

// By path: a DOM test environment gives modules an import.meta.url that isn't a file.
/** The repository's root. */
export const ROOT = path.join(import.meta.dirname, "../..");
const ROOT_PREFIX = "$TURBO_ROOT$/";

/** The tasks that run a package's tests, whose cached result a file they read must invalidate. */
const TEST_TASKS = ["test", "test:coverage"] as const;

export type TurboConfig = {
  globalDependencies?: string[];
  tasks: Record<string, { inputs?: string[] } | undefined>;
};

/** turbo.json, as the repository holds it. */
export const turboConfig = () =>
  JSON.parse(readFileSync(path.join(ROOT, "turbo.json"), "utf8")) as TurboConfig;

/**
 * The files outside a package that turbo hashes into its tests' cached results: the global
 * dependencies and each test task's `$TURBO_ROOT$/` inputs. Throws unless every test task lists
 * the same.
 */
export function rootInputs(turbo: TurboConfig): string[] {
  const [first, ...rest] = TEST_TASKS.map((task) =>
    (turbo.tasks[task]?.inputs ?? [])
      .filter((input) => input.startsWith(ROOT_PREFIX))
      .map((input) => input.slice(ROOT_PREFIX.length)),
  );
  for (const [index, inputs] of rest.entries()) {
    if (JSON.stringify(inputs) !== JSON.stringify(first)) {
      throw new Error(`turbo.json's ${TEST_TASKS[index + 1]} names other root inputs than test`);
    }
  }
  return [...(turbo.globalDependencies ?? []), ...(first ?? [])];
}

/**
 * The text of a file by its path from the repository's root, for a test that reads a file outside
 * its package (`docs/`, Compose, CI). Throws unless turbo.json's test tasks name the file among
 * their inputs, so that a change to it never lets `pnpm check` pass from a stale cache.
 */
export function repoFile(file: string): string {
  if (!rootInputs(turboConfig()).some((input) => path.matchesGlob(file, input))) {
    throw new Error(`${file} isn't among the root inputs of turbo.json's test tasks`);
  }
  return readFileSync(path.join(ROOT, file), "utf8");
}
