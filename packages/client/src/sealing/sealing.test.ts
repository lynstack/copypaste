import * as CORE_LIMITS from "@copypaste/core/limits";
import {
  FILE_CHUNK_BYTES,
  MAX_CRDT_STATE_BYTES,
  MAX_SNAPSHOT_BYTES,
  maxCrdtStateBytes,
  maxStoredCrdtStateBytes,
  sealedFileBytes,
} from "@copypaste/core/limits";
import * as cipher from "@copypaste/crypto/cipher";
import { contentItemData, fileChunkData, fileMetaData } from "@copypaste/crypto/clip-keys";
import type { ClipPayload, SaveClipRequest } from "@copypaste/protocol/api";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type ChangesToAppend,
  createSealing,
  FoldNeeded,
  needsFold,
  SEAL_LIMITS,
  sealLimitsOf,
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
  openFileStream,
  sealText,
  sealAppend,
  openText,
} = createSealing(cipher);

const newKey = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

/** A clip's key as sealing takes it, named `keyId`. */
const newSealKey = async (keyId = "keyid") => ({ key: await newKey(), keyId });

describe("sealBytes and openBytes", () => {
  const bytes = Uint8Array.of(0, 1, 2, 250, 255);

  it("round-trip plain bytes as base64", async () => {
    const sealed = await sealBytes(null, "doc", bytes);
    expect(sealed).toBe("AAEC+v8=");
    expect(await openBytes(null, "doc", sealed)).toEqual(bytes);
  });

  it("round-trip bytes encrypted under a key, and refuse another key", async () => {
    const under = await newSealKey();
    const sealed = await sealBytes(under, "doc", bytes);
    expect(sealed).not.toContain("AAEC+v8");
    expect(await openBytes(under, "doc", sealed)).toEqual(bytes);
    await expect(openBytes(await newSealKey(), "doc", sealed)).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  it("bind the bytes to their item and the key's id", async () => {
    const under = await newSealKey();
    const sealed = await sealBytes(under, "cursor", bytes);
    const aad = contentItemData("cursor", "keyid");
    expect(await cipher.decryptBytes(under.key, sealedBytes(sealed), aad)).toEqual(bytes.buffer);
    for (const [other, item] of [
      [under, "doc"],
      [{ ...under, keyId: "another" }, "cursor"],
    ] as const) {
      await expect(openBytes(other, item, sealed)).rejects.toMatchObject({
        name: "OperationError",
      });
    }
  });
});

/** The bytes base64 `sealed` holds. */
function sealedBytes(sealed: string) {
  return Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
}

describe("file metadata", () => {
  const asMeta = fileMetaData();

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
    expect(await openFileMeta(key, await cipher.encryptText(key, '{"name":1}', asMeta))).toBeNull();
    expect(await openFileMeta(key, await cipher.encryptText(key, "not json", asMeta))).toBeNull();
  });

  it("opens nothing sealed as another item", async () => {
    const key = await newKey();
    const meta = JSON.stringify({ name: "a", mime: "b" });
    const asBytes = await cipher.encryptText(key, meta, fileChunkData(0, true));
    expect(await openFileMeta(key, asBytes)).toBeNull();
  });
});

describe("sealFile", () => {
  const bytes = new TextEncoder().encode("file bytes");
  const meta = { name: "notes.md", mime: "text/markdown" };

  it("sends a plain clip's file as it is, under no key id", async () => {
    const body = new Blob([bytes]);
    const sealed = await sealFile(null, meta, body);
    expect(sealed).toEqual({ meta: { ...meta, keyId: null, wrappedKey: null }, body });
  });

  it("seals an encrypted clip's file name, type and bytes, which only its own key opens", async () => {
    const under = { ...(await newSealKey("the-key-id")), wrapped: "wrapped key" };
    const sealed = await sealFile(under, meta, new Blob([bytes]));
    expect(sealed.meta.mime).toBe("application/octet-stream");
    expect(sealed.meta).toMatchObject({ keyId: "the-key-id", wrappedKey: "wrapped key" });
    expect(await openFileMeta(under.key, sealed.meta.name)).toEqual(meta);
    const opened = openFileStream(under.key, sealed.body.stream());
    expect(new Uint8Array(await new Response(opened).arrayBuffer())).toEqual(bytes);
    // One chunk, the file's only and last, of its bytes: it opens as nothing else.
    const stored = new Uint8Array(await sealed.body.arrayBuffer());
    const asOnlyChunk = fileChunkData(0, true);
    expect(new Uint8Array(await cipher.decryptBytes(under.key, stored, asOnlyChunk))).toEqual(
      bytes,
    );
    await expect(cipher.decryptBytes(under.key, stored, fileMetaData())).rejects.toMatchObject({
      name: "OperationError",
    });
  });

  it("seals a file larger than a chunk in chunks, as large as the limits count", async () => {
    const under = { ...(await newSealKey()), wrapped: "wrapped key" };
    const large = Uint8Array.from({ length: 2 * FILE_CHUNK_BYTES + 5 }, (_, i) => i % 251);
    const sealed = await sealFile(under, meta, new Blob([large]));
    expect(sealed.body.size).toBe(sealedFileBytes(large.length));
    const opened = openFileStream(under.key, sealed.body.stream());
    expect(new Uint8Array(await new Response(opened).arrayBuffer())).toEqual(large);
  });

  it("errors the stream of a file that doesn't open under the key", async () => {
    const under = { ...(await newSealKey()), wrapped: "wrapped key" };
    const sealed = await sealFile(under, meta, new Blob([bytes]));
    const opened = openFileStream(await newKey(), sealed.body.stream());
    await expect(new Response(opened).arrayBuffer()).rejects.toMatchObject({
      name: "OperationError",
    });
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
    expect(await sealAppend(null, sent)).toEqual({
      update: "AQID",
      snapshot: "BA==",
      expectKeyId: null,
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

  it("seals the update and snapshot under the key, expecting its key id", async () => {
    const under = await newSealKey();
    const sealed = await sealAppend(under, sent);
    expect(sealed.expectKeyId).toBe("keyid");
    expect(await openBytes(under, "doc", sealed.update)).toEqual(sent.update);
    expect(await openBytes(under, "snapshot", sealed.snapshot ?? "")).toEqual(sent.snapshot);
  });

  it("appends an update up to its cap, and asks for a fold past it", async () => {
    const under = (maxUpdateBytes: number) =>
      createSealing(cipher, () => ({ ...SEAL_LIMITS, maxUpdateBytes })).sealAppend(null, sent);
    expect(await under("AQID".length)).toMatchObject({ update: "AQID" });
    await expect(under("AQID".length - 1)).rejects.toBeInstanceOf(FoldNeeded);
  });

  it("leaves out a snapshot past its cap", async () => {
    const big = { ...sent, snapshot: new Uint8Array(MAX_SNAPSHOT_BYTES) };
    expect(await sealAppend(null, big)).not.toHaveProperty("snapshot");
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
    expect(await sealText(null, sent)).toEqual({
      content: "hello",
      state: "AQID",
      snapshot: "BAU=",
      expectKeyId: null,
      encrypted: false,
    });
  });

  it("seals all of it under the key, naming the key id the server must find", async () => {
    const under = await newSealKey();
    const sealed = await sealText(under, sent);
    expect(sealed).toMatchObject({ expectKeyId: "keyid", encrypted: true });
    const asText = contentItemData("text", "keyid");
    expect(await cipher.decryptText(under.key, sealed.content, asText)).toBe("hello");
    expect(await openBytes(under, "doc", sealed.state ?? "")).toEqual(sent.state);
    expect(await openBytes(under, "snapshot", sealed.snapshot ?? "")).toEqual(sent.snapshot);
  });

  it("sends the text alone when its state is past the cap", async () => {
    const big = { ...sent, state: new Uint8Array(MAX_CRDT_STATE_BYTES + 1) };
    expect(await sealText(null, big)).toEqual({
      content: "hello",
      expectKeyId: null,
      encrypted: false,
    });
  });

  it("leaves out a snapshot past its cap, keeping the state", async () => {
    const big = { ...sent, snapshot: new Uint8Array(MAX_SNAPSHOT_BYTES) };
    const sealed = await sealText(null, big);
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
    createSealing(cipher, () => ({ ...SEAL_LIMITS, ...limits })).sealText(null, sent);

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
      expectKeyId: null,
      encrypted: false,
    });
  });
});

describe("sealLimitsOf", () => {
  it("keeps a clip's state and updates within the site's own caps", () => {
    const site = { maxTextBytes: 1024 };
    expect(sealLimitsOf(CORE_LIMITS, site)).toEqual({
      ...SEAL_LIMITS,
      maxStateBytes: maxCrdtStateBytes(site),
      maxUpdateBytes: maxStoredCrdtStateBytes(site),
    });
    expect(maxCrdtStateBytes(site)).toBeLessThan(MAX_CRDT_STATE_BYTES);
  });

  it("keeps any site's caps where they are the lower", () => {
    const caps = { ...CORE_LIMITS, MAX_CRDT_STATE_BYTES: 2, MAX_STORED_CRDT_STATE_BYTES: 4 };
    expect(sealLimitsOf(caps, { maxTextBytes: 1024 })).toMatchObject({
      maxStateBytes: 2,
      maxUpdateBytes: 4,
    });
  });

  it("is any site's caps while the site's limits aren't known", () => {
    expect(sealLimitsOf(CORE_LIMITS, null)).toEqual(SEAL_LIMITS);
  });
});

describe("openText", () => {
  const emptyDoc = {
    text: "",
    state: new Uint8Array(),
    snapshot: new Uint8Array(),
    createdAt: null,
  };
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
    const under = await newSealKey();
    const content = await cipher.encryptText(under.key, "secret", contentItemData("text", "keyid"));
    const state = await sealBytes(under, "doc", Uint8Array.of(7));
    const opened = await openText(clip({ content, state }), under);
    expect(opened).toEqual({
      text: "secret",
      state: Uint8Array.of(7),
      updates: [],
      stored: content,
    });
  });

  it("opens an encrypted clip that has no state yet, seeding its doc from the text", async () => {
    const under = await newSealKey();
    const content = (await sealText(under, { ...emptyDoc, text: "secret" })).content;
    expect(await openText(clip({ content }), under)).toMatchObject({ text: "secret", state: null });
  });

  it("drops a state or an update that doesn't open, which a later state brings", async () => {
    const under = await newSealKey();
    const content = (await sealText(under, { ...emptyDoc, text: "secret" })).content;
    const other = await newSealKey();
    const kept = await sealBytes(under, "doc", Uint8Array.of(1));
    const elsewhere = await sealBytes(other, "doc", Uint8Array.of(9));
    const asSnapshot = await sealBytes(under, "snapshot", Uint8Array.of(8));
    const opened = await openText(
      clip({ content, state: elsewhere, updates: ["!!", kept, asSnapshot] }),
      under,
    );
    expect(opened).toMatchObject({ text: "secret", state: null, updates: [Uint8Array.of(1)] });
  });

  it.each([
    ["another key", { otherKey: true, keyId: "keyid", item: "text" }],
    ["another key id", { otherKey: false, keyId: "another", item: "text" }],
    ["another item", { otherKey: false, keyId: "keyid", item: "snapshot" }],
  ] as const)("throws when the content is sealed under %s", async (_, sealedAs) => {
    const under = await newSealKey();
    const sealer = sealedAs.otherKey ? await newKey() : under.key;
    const aad = contentItemData(sealedAs.item, sealedAs.keyId);
    const content = await cipher.encryptText(sealer, "secret", aad);
    await expect(openText(clip({ content }), under)).rejects.toMatchObject({
      name: "OperationError",
    });
  });
});
