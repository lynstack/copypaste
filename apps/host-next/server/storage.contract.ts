import { randomUUID } from "node:crypto";
import { OPAQUE_MIME } from "@copypaste/react/shared/api";
import { afterAll, describe, expect, it } from "vitest";
import config from "@/copypaste.config";
import { drivers } from "./drivers";

// The rules of `StorageDriver`, checked against the real store the environment configures
// (`pnpm test:storage`). Objects go under one random prefix and are deleted afterwards.

const prefix = `contract-test/${randomUUID()}`;
const written: string[] = [];
const key = (name: string) => {
  const k = `${prefix}/${name}`;
  written.push(k);
  return k;
};

/** The store the environment names; `STORAGE_DRIVER` unset or `none` names none to check. */
function store() {
  const named = drivers.storage();
  if (named === null) throw new Error("STORAGE_DRIVER names no file store to check");
  return named;
}

const BODY = new TextEncoder().encode("<script>alert(1)</script>");

/** The life of a link meant to expire during a test, in seconds. */
const SHORT_LINK_SECONDS = 1;
/**
 * How long until such a link has surely expired, in ms: a store reads its expiry on its own
 * clock, in whole seconds, so a real wait, with a second and a half to spare.
 */
const PAST_SHORT_LINK_MS = SHORT_LINK_SECONDS * 1_000 + 1_500;
const pastShortLink = () => new Promise((resolve) => setTimeout(resolve, PAST_SHORT_LINK_MS));

async function put(
  name: string,
  body: Uint8Array<ArrayBuffer>,
  { size = body.length, type = "text/html" } = {},
) {
  const k = key(name);
  const upload = await store().directUpload(k, size, 60);
  const res = await fetch(upload.url, {
    method: "PUT",
    body,
    headers: { "content-type": type, ...upload.headers },
  });
  return { k, upload, res };
}

const originOf = (url: string) => new URL(url).origin;

afterAll(async () => {
  await store().deleteObjects(written);
});

describe(`storage driver "${config.hasFileStore() ? config.storage().driver : "none"}"`, () => {
  it("accepts an upload of exactly the size it was issued for, and reports that size", async () => {
    const { k, upload, res } = await put("exact", BODY);
    expect(res.ok, `PUT answered ${res.status}: ${await res.text()}`).toBe(true);
    expect(await store().objectSize(k)).toBe(BODY.length);
    for (const name of Object.keys(upload.headers)) expect(name).toBe(name.toLowerCase());
  });

  it("reports the size uploaded of a type it may compress when serving", async () => {
    const json = new TextEncoder().encode(JSON.stringify({ items: Array(4096).fill("item") }));
    const { k, res } = await put("compressible", json, { type: "application/json" });
    expect(res.ok, `PUT answered ${res.status}: ${await res.text()}`).toBe(true);
    expect(await store().objectSize(k)).toBe(json.length);
  });

  it("refuses an upload of another size, storing nothing", async () => {
    const { k, res } = await put("wrong-size", BODY, { size: BODY.length - 1 });
    expect(res.ok).toBe(false);
    expect(await store().objectSize(k)).toBeNull();
  });

  it("refuses an upload once its link has expired", async () => {
    const k = key("late");
    const upload = await store().directUpload(k, BODY.length, SHORT_LINK_SECONDS);
    await pastShortLink();
    const res = await fetch(upload.url, { method: "PUT", body: BODY, headers: upload.headers });
    expect(res.ok).toBe(false);
    expect(await store().objectSize(k)).toBeNull();
  });

  it("serves a download as an opaque attachment, with the bytes uploaded", async () => {
    const { k } = await put("download", BODY);
    const res = await fetch(await store().downloadUrl(k, 60));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition") ?? "").toMatch(/^attachment/);
    expect(res.headers.get("content-type")).toBe(OPAQUE_MIME);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BODY);
  });

  it("stops serving a download once its link has expired", async () => {
    const { k } = await put("expired-download", BODY);
    const url = await store().downloadUrl(k, SHORT_LINK_SECONDS);
    await pastShortLink();
    expect((await fetch(url)).ok).toBe(false);
  });

  it("names, for the CSP, every origin its links point at", async () => {
    const k = key("origins");
    const origins = store().browserOrigins();
    expect(origins).toContain(originOf((await store().directUpload(k, 1, 60)).url));
    expect(origins).toContain(originOf(await store().downloadUrl(k, 60)));
  });

  it("copies an object inside the store, left alone by a later upload, replaced by a later copy", async () => {
    const { k: source, upload } = await put("copied.upload", BODY);
    const target = key("copied");
    await store().copyObject(source, target);
    const other = new TextEncoder().encode("x".repeat(BODY.length));
    const again = await fetch(upload.url, {
      method: "PUT",
      body: other,
      headers: { "content-type": "text/html", ...upload.headers },
    });
    expect(again.ok, `PUT again answered ${again.status}`).toBe(true);
    const res = await fetch(await store().downloadUrl(target, 60));
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BODY);
    // A second copy replaces what the first left there.
    await store().copyObject(source, target);
    const again2 = await fetch(await store().downloadUrl(target, 60));
    expect(new Uint8Array(await again2.arrayBuffer())).toEqual(other);
  });

  it("refuses to copy an object that doesn't exist", async () => {
    await expect(
      store().copyObject(key("never-copied.upload"), key("never-copied")),
    ).rejects.toThrow(/^Storage copy failed \(40\d\)$/);
  });

  it("reads a missing object's size as null", async () => {
    expect(await store().objectSize(key("never-written"))).toBeNull();
  });

  it("deletes objects, counting one already gone as deleted", async () => {
    const { k } = await put("deleted", BODY);
    const { k: other } = await put("deleted-too", BODY);
    const gone = key("never-written-either");
    expect(await store().deleteObjects([k, other, gone])).toEqual([]);
    expect(await store().objectSize(k)).toBeNull();
    expect(await store().objectSize(other)).toBeNull();
    expect(await store().deleteObjects([k])).toEqual([]);
  });
});
