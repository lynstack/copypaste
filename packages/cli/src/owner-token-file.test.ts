import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fileOwnerTokens, OWNER_TOKENS_FOLDER } from "./owner-token-file.ts";

const SERVER = "https://copy.example";
const folder = () => path.join(mkdtempSync(path.join(tmpdir(), "copypaste-tokens-")), "copypaste");
const TOKEN = "t".repeat(32);

/** The one file a token was kept in, under `at`. */
function tokenFile(at: string) {
  const files = readdirSync(path.join(at, OWNER_TOKENS_FOLDER));
  expect(files).toHaveLength(1);
  return path.join(at, OWNER_TOKENS_FOLDER, files[0] ?? "");
}

describe("fileOwnerTokens", () => {
  it("claims a token of its own before a create, and the same one again", () => {
    const tokens = fileOwnerTokens(folder(), SERVER);
    const claimed = tokens.claim("my-clip");
    expect(claimed).toMatch(/^[\w-]{32}$/);
    expect(tokens.claim("my-clip")).toBe(claimed);
    expect(tokens.get("my-clip")).toBe(claimed);
  });

  it("keeps a token per site and clip, under neither name, readable by its user alone", () => {
    const at = folder();
    fileOwnerTokens(at, SERVER).set("my-secret-clip", TOKEN);
    expect(fileOwnerTokens(at, "https://other.example").get("my-secret-clip")).toBeNull();
    expect(fileOwnerTokens(at, SERVER).get("another")).toBeNull();
    const file = tokenFile(at);
    expect(readFileSync(file, "utf8")).toBe(TOKEN);
    expect(file).not.toContain("my-secret-clip");
    expect(file).not.toContain("copy.example");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(path.join(at, OWNER_TOKENS_FOLDER)).mode & 0o777).toBe(0o700);
    expect(statSync(at).mode & 0o777).toBe(0o700);
  });

  it("leaves no file but the token's behind, a set or a claim", () => {
    const at = folder();
    const tokens = fileOwnerTokens(at, SERVER);
    tokens.claim("my-clip");
    tokens.set("my-clip", TOKEN);
    expect(readdirSync(path.join(at, OWNER_TOKENS_FOLDER))).toHaveLength(1);
  });

  it("leaves no file behind a set it couldn't make", () => {
    const elsewhereAt = folder();
    fileOwnerTokens(elsewhereAt, SERVER).set("my-clip", TOKEN);
    const name = path.basename(tokenFile(elsewhereAt));
    const at = folder();
    // A folder where the token's file would go: renaming onto it fails.
    mkdirSync(path.join(at, OWNER_TOKENS_FOLDER, name), { recursive: true });
    fileOwnerTokens(at, SERVER).set("my-clip", TOKEN);
    expect(readdirSync(path.join(at, OWNER_TOKENS_FOLDER))).toEqual([name]);
  });

  it("keeps the tokens two runs at once set, each read before the other wrote", () => {
    const at = folder();
    const first = fileOwnerTokens(at, SERVER);
    const second = fileOwnerTokens(at, SERVER);
    expect([first.get("one"), second.get("two")]).toEqual([null, null]);
    first.set("one", TOKEN);
    second.set("two", "s".repeat(32));
    expect(fileOwnerTokens(at, SERVER).get("one")).toBe(TOKEN);
    expect(fileOwnerTokens(at, SERVER).get("two")).toBe("s".repeat(32));
  });

  it("answers two runs claiming one clip with the token the first kept", () => {
    const at = folder();
    const first = fileOwnerTokens(at, SERVER);
    const second = fileOwnerTokens(at, SERVER);
    const claimed = first.claim("my-clip");
    expect(second.claim("my-clip")).toBe(claimed);
  });

  // Root reads a file whatever its mode, so the unreadable token stands for nothing there.
  it.skipIf(process.getuid?.() === 0)(
    "never writes a claim over a token kept meanwhile, though it couldn't read it",
    () => {
      const at = folder();
      fileOwnerTokens(at, SERVER).set("my-clip", TOKEN);
      const file = tokenFile(at);
      // Unreadable, it stands for one another run claimed after this one found none.
      chmodSync(file, 0o000);
      expect(fileOwnerTokens(at, SERVER).claim("my-clip")).toBeNull();
      chmodSync(file, 0o600);
      expect(readFileSync(file, "utf8")).toBe(TOKEN);
      expect(readdirSync(path.join(at, OWNER_TOKENS_FOLDER))).toEqual([path.basename(file)]);
    },
  );

  it("drops a token only while it is the one kept", () => {
    const tokens = fileOwnerTokens(folder(), SERVER);
    tokens.set("my-clip", TOKEN);
    tokens.drop("my-clip", "s".repeat(32));
    expect(tokens.get("my-clip")).toBe(TOKEN);
    tokens.drop("my-clip", TOKEN);
    expect(tokens.get("my-clip")).toBeNull();
  });

  it("replaces a kept token of a form the server would refuse", () => {
    const tokens = fileOwnerTokens(folder(), SERVER);
    tokens.set("my-clip", "not-a-token");
    expect(tokens.claim("my-clip")).toMatch(/^[\w-]{32}$/);
  });

  it("works on, owning nothing, where it can't keep a token", () => {
    const at = folder();
    const blocked = path.join(at, "blocked");
    mkdirSync(at, { recursive: true });
    writeFileSync(blocked, "a file where the folder would be");
    const tokens = fileOwnerTokens(blocked, SERVER);
    expect(tokens.claim("my-clip")).toBeNull();
    tokens.set("my-clip", TOKEN);
    expect(tokens.get("my-clip")).toBeNull();
  });
});
