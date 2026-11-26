import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** A recipe a module defines: a const given a `cva` or `sva` call, exported or not. */
const RECIPE = /\bconst (\w+) = [cs]va\(/g;

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(file);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
  });

/** The `recipes.test.ts` nearest above `file`, up to `root`; null if there is none. */
function recipesTestOf(file: string, root: string): string | null {
  for (let dir = path.dirname(file); dir.startsWith(root); dir = path.dirname(dir)) {
    const test = path.join(dir, "recipes.test.ts");
    if (existsSync(test)) return test;
    if (dir === root) break;
  }
  return null;
}

/**
 * Each recipe defined below `root` that the `recipes.test.ts` of its slice (the nearest one above
 * it) doesn't name, as "file: recipe" from `root`: one left out is never checked for conflicts.
 */
export function unlistedRecipes(root: string): string[] {
  return sourceFiles(root).flatMap((file) => {
    const test = recipesTestOf(file, root);
    const listed = test === null ? "" : readFileSync(test, "utf8");
    return [...readFileSync(file, "utf8").matchAll(RECIPE)]
      .map((match) => match[1] ?? "")
      .filter((name) => !new RegExp(`\\b${name}\\b`).test(listed))
      .map((name) => `${path.relative(root, file)}: ${name}`);
  });
}
