import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { planOfReferenceHost } from "@lynstack/create-copypaste/reference-host";
import { describe, expect, it } from "vitest";

const HOST = path.join(import.meta.dirname, "..");

/**
 * This host's files the generator doesn't write: its tests and their tools, the pages a host of
 * its own keeps beside the app's, and its guides.
 */
const REFERENCE_ONLY = [
  /^(e2e|test)\//,
  /\.(test|contract)\.tsx?$/,
  /^app\/\(host\)\//,
  /^(eslint\.config\.mjs|playwright\.config\.ts|vitest(\.\w+)?\.config\.mts)$/,
  // Next.js's own block (`next dev` writes it), and this host's guide to itself.
  /^(AGENTS|CLAUDE|README)\.md$/,
];

/** The host's files git tracks or would: what is committed, or new and not ignored. */
function hostFiles(): string[] {
  const listed = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z", "."], {
    cwd: HOST,
    encoding: "utf8",
  });
  return listed.split("\0").filter((file) => file !== "");
}

describe("this host, as the generator writes the reference host", () => {
  const plan = planOfReferenceHost(HOST);

  it.each([...plan.keys()])("has %s as generated (`pnpm generate:host` writes it)", (at) => {
    const expected = plan.get(at);
    const file = path.join(HOST, at);
    if (typeof expected === "string") expect(readFileSync(file, "utf8")).toBe(expected);
    else expect(Buffer.compare(readFileSync(file), Buffer.from(expected ?? []))).toBe(0);
  });

  it("holds no file but those generated and its own", () => {
    const orphans = hostFiles().filter(
      (file) => !plan.has(file) && !REFERENCE_ONLY.some((pattern) => pattern.test(file)),
    );
    expect(orphans).toEqual([]);
  });
});
