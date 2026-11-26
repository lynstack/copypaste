import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeHost } from "./write-host.ts";

let folder = "";
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const inFolder = (at: string) => path.join(folder, at);

describe("writeHost", () => {
  it("writes each file, in folders it makes, and returns their paths", () => {
    folder = mkdtempSync(path.join(tmpdir(), "write-host-"));
    const written = writeHost(
      folder,
      new Map<string, string | Uint8Array>([
        ["a/b/text.ts", "text\n"],
        ["icon.png", new Uint8Array([1, 2, 3])],
      ]),
    );
    expect(written).toEqual(["a/b/text.ts", "icon.png"]);
    expect(readFileSync(inFolder("a/b/text.ts"), "utf8")).toBe("text\n");
    expect([...readFileSync(inFolder("icon.png"))]).toEqual([1, 2, 3]);
  });

  it("writes only what differs, and leaves the folder's other files", () => {
    folder = mkdtempSync(path.join(tmpdir(), "write-host-"));
    mkdirSync(inFolder("e2e"));
    writeFileSync(inFolder("e2e/own.spec.ts"), "own\n");
    writeFileSync(inFolder("same.ts"), "same\n");
    writeFileSync(inFolder("icon.png"), new Uint8Array([1, 2, 3]));
    writeFileSync(inFolder("changed.ts"), "old\n");
    const unchangedAt = statSync(inFolder("same.ts")).mtimeMs;
    const written = writeHost(
      folder,
      new Map<string, string | Uint8Array>([
        ["same.ts", "same\n"],
        ["icon.png", new Uint8Array([1, 2, 3])],
        ["changed.ts", "new\n"],
      ]),
    );
    expect(written).toEqual(["changed.ts"]);
    expect(readFileSync(inFolder("changed.ts"), "utf8")).toBe("new\n");
    expect(statSync(inFolder("same.ts")).mtimeMs).toBe(unchangedAt);
    expect(readFileSync(inFolder("e2e/own.spec.ts"), "utf8")).toBe("own\n");
  });

  it("writes bytes that differ from the file's", () => {
    folder = mkdtempSync(path.join(tmpdir(), "write-host-"));
    writeFileSync(inFolder("icon.png"), new Uint8Array([1, 2, 3]));
    expect(writeHost(folder, new Map([["icon.png", new Uint8Array([1, 2, 4])]]))).toEqual([
      "icon.png",
    ]);
    expect([...readFileSync(inFolder("icon.png"))]).toEqual([1, 2, 4]);
  });
});
