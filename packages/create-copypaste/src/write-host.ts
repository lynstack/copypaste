import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { HostPlan } from "./plan.ts";

const sameContent = (file: string, content: string | Uint8Array) =>
  existsSync(file) &&
  (typeof content === "string"
    ? readFileSync(file, "utf8") === content
    : Buffer.compare(readFileSync(file), content) === 0);

/**
 * Writes each file of `plan` under `folder` that differs from what is there, and returns their
 * paths. Leaves every other file in `folder` as it is: a host's own files, its tests, its builds.
 */
export function writeHost(folder: string, plan: HostPlan): string[] {
  const written: string[] = [];
  for (const [at, content] of plan) {
    const file = path.join(folder, ...at.split("/"));
    if (sameContent(file, content)) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
    written.push(at);
  }
  return written;
}
