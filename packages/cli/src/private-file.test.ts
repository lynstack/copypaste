import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { hashedName, removeQuietly, writePrivateFile } from "./private-file.ts";

function folder() {
  const made = mkdtempSync(path.join(tmpdir(), "copypaste-private-"));
  onTestFinished(() => rmSync(made, { recursive: true, force: true }));
  return made;
}

const modeOf = (file: string) => statSync(file).mode & 0o777;

describe("writePrivateFile", () => {
  it("writes the file whole, for this user alone, in a folder for them alone, leaving no other", () => {
    const root = folder();
    const file = path.join(root, "private", "secret");
    expect(writePrivateFile(file, "one")).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("one");
    expect(modeOf(file)).toBe(0o600);
    expect(modeOf(path.dirname(file))).toBe(0o700);
    expect(readdirSync(path.dirname(file))).toEqual(["secret"]);
  });

  it.each([
    ["replace", true, "two"],
    ["create", false, "one"],
  ] as const)("put over a file there, %s answers %s, leaving %s", (placing, placed, kept) => {
    const file = path.join(folder(), "secret");
    writePrivateFile(file, "one");
    expect(writePrivateFile(file, "two", placing)).toBe(placed);
    expect(readFileSync(file, "utf8")).toBe(kept);
    expect(readdirSync(path.dirname(file))).toEqual(["secret"]);
  });

  it("answers false when the file can't be written, leaving nothing", () => {
    const root = folder();
    writeFileSync(path.join(root, "not-a-folder"), "");
    expect(writePrivateFile(path.join(root, "not-a-folder", "secret"), "one")).toBe(false);
    expect(readdirSync(root)).toEqual(["not-a-folder"]);
  });
});

describe("hashedName", () => {
  it("is the SHA-256 of the parts a line apart, naming none of them", () => {
    const name = hashedName("https://copy.example", "my-clip");
    expect(name).toBe(createHash("sha256").update("https://copy.example\nmy-clip").digest("hex"));
    expect(name).not.toContain("my-clip");
  });
});

describe("removeQuietly", () => {
  it("removes a file, and says nothing of one not there", () => {
    const file = path.join(folder(), "secret");
    writeFileSync(file, "");
    removeQuietly(file);
    expect(() => statSync(file)).toThrow(expect.objectContaining({ code: "ENOENT" }));
    expect(() => removeQuietly(file)).not.toThrow();
  });
});
