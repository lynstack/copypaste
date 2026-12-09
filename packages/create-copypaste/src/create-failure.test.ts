import type * as Fs from "node:fs";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/** Writes that succeed before the next one fails, as a full disk would part way through. */
const writes = vi.hoisted(() => ({ left: Number.POSITIVE_INFINITY }));

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>();
  return {
    ...fs,
    writeFileSync: (...args: Parameters<typeof Fs.writeFileSync>) => {
      if (writes.left <= 0) throw new Error("ENOSPC: no space left on device");
      writes.left -= 1;
      fs.writeFileSync(...args);
    },
  };
});

const { answeredHost, createHost } = await import("./create.ts");

const host = answeredHost({
  runtime: "vercel",
  db: "postgrest",
  storage: "s3",
  realtime: "supabase",
  packageManager: "npm",
});

let root = "";
afterEach(() => {
  writes.left = Number.POSITIVE_INFINITY;
  rmSync(root, { recursive: true, force: true });
});

describe("createHost, when a write fails part way", () => {
  it("removes nothing when it can't make the folder", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-failure-"));
    chmodSync(root, 0o500);
    try {
      expect(() => createHost(path.join(root, "paste"), host)).toThrow("EACCES");
      expect(readdirSync(root)).toEqual([]);
    } finally {
      chmodSync(root, 0o700);
    }
  });

  it("removes the folders it made above the host's, and none it didn't", () => {
    root = mkdtempSync(path.join(tmpdir(), "create-failure-"));
    writes.left = 3;
    expect(() => createHost(path.join(root, "a", "b", "paste"), host)).toThrow("ENOSPC");
    expect(readdirSync(root)).toEqual([]);
  });

  it.each([
    ["removes the folder it made", false],
    ["empties the folder it was given", true],
  ])("%s, and rethrows", (_case, existed) => {
    root = mkdtempSync(path.join(tmpdir(), "create-failure-"));
    const folder = path.join(root, "paste");
    if (existed) mkdirSync(folder);
    writes.left = 3;
    expect(() => createHost(folder, host)).toThrow("ENOSPC: no space left on device");
    expect(existsSync(folder)).toBe(existed);
    if (existed) expect(readdirSync(folder)).toEqual([]);
  });
});
