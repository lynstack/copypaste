import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { EntryKey } from "#/shared/api";
import { KDF_ITERATIONS } from "#/shared/config";
import { contentKey } from "#/shared/crypto";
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
    expect(wholeSaveBody(sealed, base, { saveId: "id", expectKeyId: null })).toEqual({
      content: "c",
      state: "s",
      snapshot: undefined,
      baseVersion: 3,
      baseCreatedAt: CREATED_AT,
      mustExist: true,
      expectKeyId: null,
      saveId: "id",
    });
  });
});

describe("createBody", async () => {
  const text = { content: "c", state: "s", snapshot: "n" };
  const slot = {
    slotId: "00000000-0000-4000-8000-00000000a001",
    kind: "passphrase",
    salt: "cGFzc3BocmFzZS1zYWx0IQ==",
    kdfIterations: KDF_ITERATIONS,
    wrappedRoot: "w",
    sealedSecret: null,
  } as const;
  const held = {
    key: await contentKey(new Uint8Array(32)),
    keyId: "keyid",
    root: new Uint8Array(),
    secrets: {} as CryptoKey,
    proof: "proof",
    opener: { kind: "passphrase", salt: slot.salt, keys: { unwrap: {} as CryptoKey, wrap: null } },
    slots: [slot],
  } as const;

  it("sets the clip's key: its id, slots, proof and a new entry key pair, with burn-after-read", async () => {
    const body = await createBody({ ...text, encrypted: true, held }, { burnAfterRead: true });
    expect(body).toStrictEqual({
      ...text,
      encrypted: true,
      keyId: "keyid",
      keySlots: [slot],
      keyProof: "proof",
      entryKey: expect.any(Object),
      burnAfterRead: true,
    });
    expect(v.is(EntryKey, body.entryKey)).toBe(true);
    const again = await createBody({ ...text, encrypted: true, held }, { burnAfterRead: true });
    expect(again.entryKey).not.toEqual(body.entryKey);
  });

  it("names no key for a plain clip", async () => {
    const body = await createBody(
      { ...text, encrypted: false, held: null },
      { burnAfterRead: false },
    );
    expect(body).toStrictEqual({ ...text, encrypted: false, burnAfterRead: false });
  });
});
