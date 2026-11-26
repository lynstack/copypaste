// What the packages we publish build in from npm, and how, shared by their tsdown configs.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/**
 * The npm packages a package we publish builds in instead of depending on: each one
 * pnpm-workspace.yaml patches, whose patch a host installing it from npm would not get, and the
 * package that imports it.
 */
export const BUILT_IN_NPM = ["@supabase/realtime-js", "@supabase/phoenix"];

/**
 * Rolldown's input options that take a built-in package's ES module build over its CommonJS one,
 * which `platform: "node"` picks first.
 */
export const ES_MODULES_FIRST = { resolve: { mainFields: ["module", "main"] } };

const manifestName = (folder: string) =>
  (JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")) as { name?: string }).name;

/** The folder of the package `name` resolves to from `folder`, or `undefined` if none does. */
function packageRoot(name: string, folder: string): string | undefined {
  let entry: string;
  try {
    entry = createRequire(path.join(folder, "package.json")).resolve(name);
  } catch {
    return undefined;
  }
  for (let dir = path.dirname(entry); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "package.json")) && manifestName(dir) === name) return dir;
  }
  return undefined;
}

/**
 * tsdown `copy` entries that put the license file of each of `names` (`BUILT_IN_NPM`) in
 * `to/<its name>/`, as their MIT licenses ask of a copy of their code. Each is resolved from
 * `from` (the folder of the package of ours that imports the first) or from an earlier one's
 * folder. Throws on one that resolves from neither or holds no license file.
 */
export function builtInLicenses(
  from: string,
  to: string,
  names = BUILT_IN_NPM,
): { from: string; to: string }[] {
  const folders: string[] = [from];
  return names.map((name) => {
    const root = folders.map((folder) => packageRoot(name, folder)).find(Boolean);
    if (!root) throw new Error(`${name} resolves from none of ${folders.join(", ")}`);
    folders.push(root);
    const license = readdirSync(root).find((file) => /^licen[cs]e(\.\w+)?$/i.test(file));
    if (!license) throw new Error(`${name} holds no license file`);
    return { from: path.join(root, license), to: `${to}/${name}` };
  });
}
