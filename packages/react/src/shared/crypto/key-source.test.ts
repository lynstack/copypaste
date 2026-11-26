import { describe, expect, it } from "vitest";
import { linkSecretOf, lockOf } from "./key-source";

const SALT = "c2FsdHNhbHRzYWx0c2FsdA==";
const SECRET = "AbC_-9xyzXYZ0123456789";

describe("lockOf", () => {
  it("names a passphrase's key by its salt and count", () => {
    expect(lockOf(SALT, { kind: "passphrase", kdfIterations: 600_000 })).toEqual({
      kind: "passphrase",
      salt: SALT,
      kdfIterations: 600_000,
    });
  });

  it("names a link's key by its salt alone, never its secret", () => {
    expect(lockOf(SALT, { kind: "link", secret: SECRET })).toEqual({ kind: "link", salt: SALT });
  });
});

describe("linkSecretOf", () => {
  it.each([
    ["a link's key", { kind: "link", secret: SECRET } as const, SECRET],
    ["a passphrase's key", { kind: "passphrase", kdfIterations: 600_000 } as const, null],
    ["no key", null, null],
  ])("gives the secret of %s", (_case, source, secret) => {
    expect(linkSecretOf(source)).toBe(secret);
  });
});
