import { describe, expect, it } from "vitest";
import { KDF_ITERATIONS } from "#/shared/config";
import { NoClipTaken } from "./save-errors";
import { clipTakenBase, createBody, wholeSaveBody } from "./whole-save";

const CREATED_AT = "2026-01-01T00:00:00.000Z";

describe("clipTakenBase", () => {
  it("names the clip and version the doc took", () => {
    expect(clipTakenBase({ version: 3, createdAt: CREATED_AT })).toEqual({
      version: 3,
      createdAt: CREATED_AT,
    });
  });

  it("refuses a doc that took no clip, before any body is built", () => {
    expect(() => clipTakenBase({ version: 0, createdAt: null })).toThrow(NoClipTaken);
  });
});

describe("wholeSaveBody", () => {
  it("names the clip and the version the text was taken over", () => {
    const sealed = { content: "c", state: "s", snapshot: undefined };
    const base = clipTakenBase({ version: 3, createdAt: CREATED_AT });
    expect(wholeSaveBody(sealed, base, { saveId: "id", expectSalt: null })).toEqual({
      content: "c",
      state: "s",
      snapshot: undefined,
      baseVersion: 3,
      baseCreatedAt: CREATED_AT,
      mustExist: true,
      expectSalt: null,
      saveId: "id",
    });
  });
});

describe("createBody", () => {
  const sealed = {
    content: "c",
    state: "s",
    snapshot: "n",
    encrypted: true,
    expectSalt: "salt",
    keyCheck: "check",
  };
  const sent = { content: "c", state: "s", snapshot: "n", encrypted: true, salt: "salt" };

  it.each([
    [
      "a passphrase's, with its count",
      { kind: "passphrase", salt: "salt", kdfIterations: KDF_ITERATIONS } as const,
      { keyKind: "passphrase", kdfIterations: KDF_ITERATIONS },
    ],
    ["a link's, with no count", { kind: "link", salt: "salt" } as const, { keyKind: "link" }],
  ])("sets the clip's key, named as %s, its key check and burn-after-read", (_c, lock, named) => {
    expect(createBody({ ...sealed, lock }, { burnAfterRead: true })).toStrictEqual({
      ...sent,
      keyCheck: "check",
      ...named,
      burnAfterRead: true,
    });
  });

  it("names no key for a plain clip", () => {
    const plain = {
      ...sealed,
      encrypted: false,
      expectSalt: null,
      keyCheck: undefined,
      lock: null,
    };
    expect(createBody(plain, { burnAfterRead: false })).toStrictEqual({
      ...sent,
      encrypted: false,
      salt: null,
      keyCheck: undefined,
      burnAfterRead: false,
    });
  });
});
