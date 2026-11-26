import { MAX_CRDT_STATE_BYTES, MAX_SNAPSHOT_BYTES } from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import { importLinkKey } from "@copypaste/crypto/link-key";
import { type ClipPayload, KEY_CHECK_RE, type SaveClipRequest } from "@copypaste/protocol/api";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type ChangesToAppend,
  createSealing,
  FoldNeeded,
  needsFold,
  SEAL_LIMITS,
  type SealedAppend,
  type SealLimits,
} from "./sealing.ts";
import { ApiError } from "../api/api-error.ts";

const {
  sealBytes,
  openBytes,
  sealFileMeta,
  openFileMeta,
  sealFile,
  sealText,
  sealAppend,
  openText,
  sealKeyCheck,
  opensKeyCheck,
} = createSealing({ ...cipher, importLinkKey });

const newKey = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

describe("sealBytes and openBytes", () => {
  const bytes = Uint8Array.of(0, 1, 2, 250, 255);

  it("round-trip plain bytes as base64", async () => {
    const sealed = await sealBytes(null, bytes);
    expect(sealed).toBe("AAEC+v8=");
    expect(await openBytes(null, sealed)).toEqual(bytes);
  });

  it("round-trip bytes encrypted under a key, and refuse another key", async () => {
    const key = await newKey();
    const sealed = await sealBytes(key, bytes);
    expect(sealed).not.toContain("AAEC+v8");
    expect(await openBytes(key, sealed)).toEqual(bytes);
    await expect(openBytes(await newKey(), sealed)).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});

describe("file metadata", () => {
  it("opens what it sealed", async () => {
    const key = await newKey();
    const meta = { name: "notes.md", mime: "text/markdown" };
    expect(await openFileMeta(key, await sealFileMeta(key, meta))).toEqual(meta);
  });

  it("opens nothing under another key, or that isn't metadata", async () => {
    const key = await newKey();
    expect(
      await openFileMeta(await newKey(), await sealFileMeta(key, { name: "a", mime: "b" })),
    ).toBeNull();
    expect(await openFileMeta(key, await cipher.encryptText(key, '{"name":1}'))).toBeNull();
    expect(await openFileMeta(key, await cipher.encryptText(key, "not json"))).toBeNull();
  });
});

describe("sealFile", () => {
  const bytes = new TextEncoder().encode("file bytes");
  const meta = { name: "notes.md", mime: "text/markdown" };

  it("sends a plain clip's file as it is, under no salt", async () => {
    const body = new Blob([bytes]);
    const sealed = await sealFile(null, "ignored", meta, body);
    expect(sealed).toEqual({ meta: { ...meta, salt: null }, body });
  });

  it("seals an encrypted clip's file name, type and bytes, which only its key opens", async () => {
    const key = await newKey();
    const sealed = await sealFile(key, "the-salt", meta, new Blob([bytes]));
    expect(sealed.meta.mime).toBe("application/octet-stream");
    expect(sealed.meta.salt).toBe("the-salt");
    expect(await openFileMeta(key, sealed.meta.name)).toEqual(meta);
    const stored = new Uint8Array(await sealed.body.arrayBuffer());
    expect(new Uint8Array(await cipher.decryptBytes(key, stored))).toEqual(bytes);
  });
});

describe("sealAppend", () => {
  const sent = {
    update: Uint8Array.of(1, 2, 3),
    snapshot: Uint8Array.of(4),
    version: 7,
    createdAt: "2026-01-01T00:00:00.000Z",
  };

  it("sends a plain update over the version and clip it was taken at", async () => {
    expect(await sealAppend(null, null, sent)).toEqual({
      update: "AQID",
      snapshot: "BA==",
      expectSalt: null,
      baseVersion: 7,
      baseCreatedAt: "2026-01-01T00:00:00.000Z",
      mustExist: true,
    });
  });

  it("takes changes of a clip the doc took alone, which the append names", () => {
    expectTypeOf<
      Omit<ChangesToAppend, "createdAt"> & { createdAt: null }
    >().not.toExtend<ChangesToAppend>();
    expectTypeOf<SealedAppend>().toExtend<SaveClipRequest>();
  });

  it("seals the update and snapshot under the key, expecting its salt", async () => {
    const key = await newKey();
    const sealed = await sealAppend(key, "salt", sent);
    expect(sealed.expectSalt).toBe("salt");
    expect(await openBytes(key, sealed.update)).toEqual(sent.update);
    expect(await openBytes(key, sealed.snapshot ?? "")).toEqual(sent.snapshot);
  });

  it("appends an update up to its cap, and asks for a fold past it", async () => {
    const under = (maxUpdateBytes: number) =>
      createSealing({ ...cipher, importLinkKey }, { ...SEAL_LIMITS, maxUpdateBytes }).sealAppend(
        null,
        null,
        sent,
      );
    expect(await under("AQID".length)).toMatchObject({ update: "AQID" });
    await expect(under("AQID".length - 1)).rejects.toBeInstanceOf(FoldNeeded);
  });

  it("leaves out a snapshot past its cap", async () => {
    const big = { ...sent, snapshot: new Uint8Array(MAX_SNAPSHOT_BYTES) };
    expect(await sealAppend(null, null, big)).not.toHaveProperty("snapshot");
  });
});

describe("needsFold", () => {
  it.each([
    ["an update too large to append", new FoldNeeded(), true],
    ["a clip whose log is full", new ApiError(409, "refused", { code: "logFull" }), true],
    ["any other refusal", new ApiError(409, "refused", { code: "stale" }), false],
    ["any other error", new Error("logFull"), false],
  ])("folds for %s", (_, err, folds) => {
    expect(needsFold(err)).toBe(folds);
  });
});

describe("sealText", () => {
  const sent = {
    text: "hello",
    state: Uint8Array.of(1, 2, 3),
    snapshot: Uint8Array.of(4, 5),
    createdAt: "2026-01-01T00:00:00.000Z",
  };

  it("sends a plain clip's text with its state and snapshot, as base64", async () => {
    expect(await sealText(null, null, sent)).toEqual({
      content: "hello",
      state: "AQID",
      snapshot: "BAU=",
      expectSalt: null,
      encrypted: false,
    });
  });

  it("seals all of it under the key, naming the salt the server must find", async () => {
    const key = await newKey();
    const sealed = await sealText(key, "salt", sent);
    expect(sealed).toMatchObject({ expectSalt: "salt", encrypted: true });
    expect(await cipher.decryptText(key, sealed.content)).toBe("hello");
    expect(await openBytes(key, sealed.state ?? "")).toEqual(sent.state);
    expect(await openBytes(key, sealed.snapshot ?? "")).toEqual(sent.snapshot);
  });

  it("sends the text alone when its state is past the cap", async () => {
    const big = { ...sent, state: new Uint8Array(MAX_CRDT_STATE_BYTES + 1) };
    expect(await sealText(null, null, big)).toEqual({
      content: "hello",
      expectSalt: null,
      encrypted: false,
    });
  });

  it("leaves out a snapshot past its cap, keeping the state", async () => {
    const big = { ...sent, snapshot: new Uint8Array(MAX_SNAPSHOT_BYTES) };
    const sealed = await sealText(null, null, big);
    expect(sealed.state).toBe("AQID");
    expect(sealed.snapshot).toBeUndefined();
  });
});

describe("sealText under the caps it is given", () => {
  const sent = {
    text: "hi",
    state: Uint8Array.of(1, 2),
    snapshot: Uint8Array.of(3),
    createdAt: null,
  };
  const under = (limits: Partial<SealLimits>) =>
    createSealing({ ...cipher, importLinkKey }, { ...SEAL_LIMITS, ...limits }).sealText(
      null,
      null,
      sent,
    );

  it("keeps the state up to its cap, and leaves it out past it", async () => {
    expect(await under({ maxStateBytes: 2 })).toMatchObject({ state: "AQI=" });
    expect(await under({ maxStateBytes: 1 })).not.toHaveProperty("state");
  });

  it("keeps the snapshot up to its cap, and leaves it out past it", async () => {
    expect(await under({ maxSnapshotBytes: 4 })).toMatchObject({ snapshot: "Aw==" });
    expect(await under({ maxSnapshotBytes: 3 })).not.toHaveProperty("snapshot");
  });

  it("sends the text alone when the body would pass the request's cap", async () => {
    const whole = await under({});
    const { encrypted: _encrypted, ...fields } = whole;
    const bytes = JSON.stringify({
      ...fields,
      baseVersion: Number.MAX_SAFE_INTEGER,
      mustExist: true,
    }).length;
    expect(await under({ maxRequestBodyBytes: bytes })).toEqual(whole);
    expect(await under({ maxRequestBodyBytes: bytes - 1 })).toEqual({
      content: "hi",
      expectSalt: null,
      encrypted: false,
    });
  });
});

describe("openText", () => {
  const clip = (fields: Partial<ClipPayload>) =>
    ({ content: "hello", state: null, updates: [], ...fields }) as ClipPayload;

  it("opens a plain clip's text, state and updates as they are stored", async () => {
    const opened = await openText(clip({ state: "AQID", updates: ["BAU="] }), null);
    expect(opened).toEqual({
      text: "hello",
      state: Uint8Array.of(1, 2, 3),
      updates: [Uint8Array.of(4, 5)],
      stored: "hello",
    });
  });

  it("opens an encrypted clip under its key, keeping the ciphertext as what is stored", async () => {
    const key = await newKey();
    const content = await cipher.encryptText(key, "secret");
    const state = await sealBytes(key, Uint8Array.of(7));
    const opened = await openText(clip({ content, state }), key);
    expect(opened).toEqual({
      text: "secret",
      state: Uint8Array.of(7),
      updates: [],
      stored: content,
    });
  });

  it("drops a state or an update that doesn't open, which a later state brings", async () => {
    const key = await newKey();
    const content = await cipher.encryptText(key, "secret");
    const other = await newKey();
    const kept = await sealBytes(key, Uint8Array.of(1));
    const opened = await openText(
      clip({ content, state: await sealBytes(other, Uint8Array.of(9)), updates: ["!!", kept] }),
      key,
    );
    expect(opened).toMatchObject({ state: null, updates: [Uint8Array.of(1)] });
  });

  it("throws when the content doesn't decrypt under the key", async () => {
    const content = await cipher.encryptText(await newKey(), "secret");
    await expect(openText(clip({ content }), await newKey())).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});

describe("the key check", () => {
  it("opens under the key that sealed it, and under no other", async () => {
    const key = await newKey();
    const check = await sealKeyCheck(key);
    expect(check).toMatch(KEY_CHECK_RE);
    expect(await opensKeyCheck(key, check)).toBe(true);
    expect(await opensKeyCheck(await newKey(), check)).toBe(false);
  });

  it("opens nothing that isn't a key check", async () => {
    const key = await newKey();
    expect(await opensKeyCheck(key, await cipher.encryptText(key, "other text"))).toBe(false);
    expect(await opensKeyCheck(key, "not base64!")).toBe(false);
  });
});

describe("sealText's key check", () => {
  const sent = { text: "t", state: Uint8Array.of(1), snapshot: Uint8Array.of(2), createdAt: null };

  it("comes under the text's key when asked for, and never for a plain text", async () => {
    const key = await newKey();
    const sealed = await sealText(key, "salt", sent, { keyCheck: true });
    expect(await opensKeyCheck(key, sealed.keyCheck ?? "")).toBe(true);
    expect(await sealText(key, "salt", sent)).not.toHaveProperty("keyCheck");
    expect(await sealText(null, null, sent, { keyCheck: true })).not.toHaveProperty("keyCheck");
  });
});
