import { describe, expect, it } from "vitest";
import { clipKeyOf, keyFieldsOf, keyLockOf } from "./key-lock.ts";

const SALT = "c2FsdHNhbHRzYWx0c2FsdA==";
const PLAIN = { encrypted: false, salt: null, keyKind: null, kdfIterations: null } as const;

describe("keyLockOf", () => {
  it.each([
    ["a plain clip", PLAIN, null],
    [
      "a passphrase's key",
      { encrypted: true, salt: SALT, keyKind: "passphrase", kdfIterations: 600_000 },
      { kind: "passphrase", salt: SALT, kdfIterations: 600_000 },
    ],
    [
      "a link's key",
      { encrypted: true, salt: SALT, keyKind: "link", kdfIterations: null },
      { kind: "link", salt: SALT },
    ],
  ] as const)("names %s", (_case, clip, lock) => {
    expect(keyLockOf(clip)).toEqual(lock);
  });

  it.each([
    ["no salt", { salt: null, keyKind: "link", kdfIterations: null }],
    ["no kind", { salt: SALT, keyKind: null, kdfIterations: null }],
    ["a passphrase with no count", { salt: SALT, keyKind: "passphrase", kdfIterations: null }],
  ] as const)("refuses an encrypted clip named with %s", (_case, key) => {
    expect(() => keyLockOf({ encrypted: true, ...key })).toThrow(
      "The server named no whole key for an encrypted clip",
    );
  });
});

describe("clipKeyOf", () => {
  it.each([
    { kind: "passphrase", salt: SALT, kdfIterations: 600_000 },
    { kind: "link", salt: SALT },
  ] as const)("names $kind's key as keyLockOf reads it back", (lock) => {
    expect(keyLockOf(clipKeyOf(lock))).toStrictEqual(lock);
  });

  it("names a link's key with no count", () => {
    expect(clipKeyOf({ kind: "link", salt: SALT }).kdfIterations).toBeNull();
  });
});

describe("keyFieldsOf", () => {
  it("names a passphrase's key by its kind and count, and a link's by its kind alone", () => {
    const passphrase = { kind: "passphrase", salt: SALT, kdfIterations: 600_000 } as const;
    expect(keyFieldsOf(passphrase)).toStrictEqual({
      keyKind: "passphrase",
      kdfIterations: 600_000,
    });
    expect(keyFieldsOf({ kind: "link", salt: SALT })).toStrictEqual({ keyKind: "link" });
  });
});
