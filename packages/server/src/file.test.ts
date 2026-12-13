import { copyPathOf, uploadPathOf } from "@copypaste/core/files";
import {
  COPY_LANDS_WITHIN_SECONDS,
  DOWNLOAD_URL_TTL_SECONDS,
  sealedFileBytes,
  UPLOAD_URL_TTL_SECONDS,
} from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { CLIP_CREATED_AT_HEADER, IDEMPOTENCY_KEY_HEADER } from "@copypaste/protocol/api";
import { REGISTER_AGAIN_CASES, SAVE_CASE, TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { FAILED_DELETE_DELAY_S } from "./queued-objects.ts";
import {
  freshKey,
  IN_SLOTS,
  keyed,
  proofHeaders,
  callRoute,
  clipRow,
  expectRefusal,
  fileRow,
  pendingFileRow,
  SENT_KEY,
} from "./test/clip-fixtures.ts";
import {
  queueAsRegistered,
  resetWorld,
  uploadObjectDue,
  world,
  writeConcurrently,
} from "./test/clip-route-world.ts";
import { testDeps } from "./test/test-deps.ts";

/** The time a test confirms an upload at, and when the file it confirms then expires. */
const NOW = Date.parse("2026-03-01T00:00:00.000Z");
const EXPIRES_AT = new Date(NOW + TEST_SITE_LIMITS.fileLifetimeDays * 86_400_000).toISOString();

/** The largest file the test's site stores, encrypted. */
const LARGEST_STORED = sealedFileBytes(TEST_SITE_LIMITS.maxFileBytes);

vi.mock("./active-clip.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof ActiveClipModule>()),
  ...(await import("./test/clip-route-world.ts")).activeClipDoubles,
}));
vi.mock("./owner-token.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof OwnerTokenModule>()),
  ...(await import("./test/clip-route-world.ts")).ownerTokenDoubles,
}));
vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));
vi.mock("./announce.ts", async () => (await import("./test/clip-route-world.ts")).announceDoubles);

const deps = testDeps();
const { startFileUpload, confirmFileUpload, getFileUrl, removeFile } = createApiRoutes(deps);

const file = fileRow();
/** The file as the browser is still uploading it. */
const pending = pendingFileRow();
const KEY_ID = "AAAAAAAAAAAAAAAAAAAAAA==";
const fileRoute = { slug: "my-clip", fileId: file.id };
/** Names the clip the page shows, as every change to one does. */
const shown = () => ({ [CLIP_CREATED_AT_HEADER]: clipRow().created_at });
/** The fixture clip's own channel, where every change to it is announced. */
const CLIP_CHANNEL = { slug: "my-clip", clip: { id: clipRow().id, burn: false, encrypted: false } };
/** The registrations tried, carried out or not. */
const registered = () => world.authorized.filter((w) => w.write === "registerFile");

beforeEach(() => {
  resetWorld();
  world.current = clipRow({ clip_files: [file] });
});

describe("POST /api/clip/files", () => {
  // A file's key, wrapped, goes with a key id, as a device sends it.
  const start = (keyId: string | null = null, size = 5, key = SENT_KEY) =>
    callRoute(
      startFileUpload,
      { slug: "my-clip" },
      {
        body: {
          name: "a",
          mime: "",
          size,
          keyId,
          wrappedKey: keyId === null ? null : SAVE_CASE.wrappedKey,
        },
        headers: keyed(shown(), key),
      },
    );

  it("takes as many files as the site allows, and no more", async () => {
    const files = (n: number) => Array.from({ length: n }, (_, i) => fileRow({ id: `${i}` }));
    world.current = clipRow({ clip_files: files(TEST_SITE_LIMITS.maxFiles - 1) });
    expect((await start(null, 5, freshKey())).status).toBe(201);
    expect(world.current.clip_files).toHaveLength(TEST_SITE_LIMITS.maxFiles);
    await expectRefusal(start(null, 5, freshKey()), 409, "filesFull");
    expect(world.uploadLinks).toHaveLength(1);
  });

  it("takes files while the site has room for them, and refuses one past it", async () => {
    // Two files of 5 bytes fill it to the byte, the clip holding none before.
    world.current = clipRow({ clip_files: [] });
    const room = 10;
    const { startFileUpload: startOnSite } = createApiRoutes(
      testDeps({ fileStorageLimitBytes: () => room }),
    );
    const startHere = () =>
      callRoute(
        startOnSite,
        { slug: "my-clip" },
        {
          body: { name: "a", mime: "", size: 5, keyId: null },
          headers: keyed(shown(), freshKey()),
        },
      );
    expect((await startHere()).status).toBe(201);
    expect((await startHere()).status).toBe(201);
    await expectRefusal(startHere(), 409, "storageFull");
    expect(world.uploadLinks).toHaveLength(2);
  });

  it("takes a file whatever the site holds, on one that sets no limit", async () => {
    const held = fileRow({ size: Number.MAX_SAFE_INTEGER - 5 });
    world.current = clipRow({ clip_files: [held] });
    const { startFileUpload: startOnSite } = createApiRoutes(
      testDeps({ fileStorageLimitBytes: () => null }),
    );
    const res = await callRoute(
      startOnSite,
      { slug: "my-clip" },
      { body: { name: "a", mime: "", size: 5, keyId: null }, headers: keyed(shown()) },
    );
    expect(res.status).toBe(201);
  });

  it("counts toward the site's room a file past its expiry, stored until the cleanup", async () => {
    world.current = clipRow({
      clip_files: [fileRow({ size: 5, expires_at: "2000-01-01T00:00:00.000Z" })],
    });
    const { startFileUpload: startOnSite } = createApiRoutes(
      testDeps({ fileStorageLimitBytes: () => 10 }),
    );
    const startHere = () =>
      callRoute(
        startOnSite,
        { slug: "my-clip" },
        {
          body: { name: "a", mime: "", size: 5, keyId: null },
          headers: keyed(shown(), freshKey()),
        },
      );
    expect((await startHere()).status).toBe(201);
    await expectRefusal(startHere(), 409, "storageFull");
    expect(world.uploadLinks).toHaveLength(1);
  });

  it("refuses a file under another key before counting the clip's files, as SQL does", async () => {
    const files = Array.from({ length: TEST_SITE_LIMITS.maxFiles }, (_, i) =>
      fileRow({ id: `${i}` }),
    );
    world.current = clipRow({ clip_files: files });
    world.registerResults = ["encryption"];
    await expectRefusal(start(), 409, "fileEncryptionChanged");
    expect(world.uploadLinks).toEqual([]);
  });

  it("refuses a file sent with no Idempotency-Key with 400, registering nothing", async () => {
    const res = await callRoute(
      startFileUpload,
      { slug: "my-clip" },
      { body: { name: "a", mime: "", size: 5, keyId: null }, headers: shown() },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `Send an ${IDEMPOTENCY_KEY_HEADER} header` });
    expect(registered()).toEqual([]);
    expect(world.uploadLinks).toEqual([]);
  });

  it("takes a file of the largest size the site stores, and refuses one larger", async () => {
    expect((await start(null, LARGEST_STORED, freshKey())).status).toBe(201);
    await expectRefusal(start(null, LARGEST_STORED + 1, freshKey()), 413, "fileTooLarge");
    expect(registered()).toHaveLength(1);
  });

  it("maps a full clip to 409 and a vanished one to 404", async () => {
    world.registerResults = ["full"];
    await expectRefusal(start(), 409, "filesFull");
    world.beforeWrite = () => (world.current = null);
    await expectRefusal(start(), 404, "notFound");
    expect(world.uploadLinks).toEqual([]);
  });

  it("registers against the clip as authorized, and authorizes again when it changed", async () => {
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    await expectRefusal(start(), 403, "deniedAttachFiles");
    expect(world.authorized).toEqual([
      { write: "registerFile", burn: false, key: SENT_KEY, keyId: null },
    ]);
    expect(world.uploadLinks).toEqual([]);
  });

  describe("sent again under its Idempotency-Key", () => {
    const KEY = "66666666-6666-4666-8666-666666666666";
    const once = () =>
      callRoute(
        startFileUpload,
        { slug: "my-clip" },
        {
          body: { name: "a", mime: "", size: 5, keyId: null },
          headers: { ...shown(), "idempotency-key": KEY },
        },
      );
    const waiting = fileRow({ uploaded: false, size: 7, created_at: "2026-01-01T00:00:00.000Z" });

    it("keeps the key with the file it registers", async () => {
      const { fileId } = await (await once()).json();
      expect(registered()).toEqual([{ write: "registerFile", burn: false, key: KEY, keyId: null }]);
      expect(world.applied.get(KEY)).toEqual({
        clipId: clipRow().id,
        kind: "register_file",
        version: null,
        answer: { file_id: fileId },
      });
    });

    it("refuses as busy a copy the database replays while the route finds nothing to", async () => {
      // As when the database's clock runs behind the route's at the end of the file's window.
      world.registerResults = ["replayed"];
      await expectRefusal(once(), 503, "busy");
      expect(world.uploadLinks).toEqual([]);
    });

    it("refuses as busy a copy the database replays whose first's file no longer waits", async () => {
      // Its record names a file the clip no longer holds pending: nothing to respond with.
      const gone = "99999999-9999-4999-8999-999999999999";
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "register_file",
        version: null,
        answer: { file_id: gone },
      });
      world.registerResults = ["replayed"];
      await expectRefusal(once(), 503, "busy");
      expect(world.uploadLinks).toEqual([]);
    });

    it.each([
      ["without its key's proof", false, 403],
      ["proving its key", true, 201],
    ])("answers a copy to an encrypted clip %s as its first", async (_, proves, status) => {
      // Within the first link's window, so the response comes from the record.
      vi.useFakeTimers({ now: Date.parse(waiting.created_at) + 1000 });
      world.current = clipRow({ ...IN_SLOTS, clip_files: [waiting] });
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "register_file",
        version: null,
        answer: { file_id: waiting.id },
      });
      const res = await callRoute(
        startFileUpload,
        { slug: "my-clip" },
        {
          body: {
            name: "a",
            mime: "",
            size: 7,
            keyId: SAVE_CASE.keyId,
            wrappedKey: SAVE_CASE.wrappedKey,
          },
          headers: { ...shown(), "idempotency-key": KEY, ...proofHeaders(proves) },
        },
      );
      expect(res.status).toBe(status);
      expect(world.uploadLinks).toHaveLength(proves ? 1 : 0);
      expect(registered()).toEqual([]);
    });

    it("refuses a copy sent again once its clip is gone", async () => {
      world.current = null;
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "register_file",
        version: null,
        answer: { file_id: file.id },
      });
      await expectRefusal(once(), 404, "notFound");
      expect(registered()).toEqual([]);
      expect(world.uploadLinks).toEqual([]);
    });

    /** Another upload of the clip still waiting, listed before the one the record names. */
    const beside = pendingFileRow({
      id: "33333333-3333-4333-8333-333333333333",
      storage_path: `${clipRow().id}/33333333-3333-4333-8333-333333333333`,
    });

    // A copy that waited for the clip's lock while the first registered finds no record when it
    // first looks: the database's result decides it, through the world's double. One sent later
    // finds the record at once, and the route decides it before registering anything.
    it.each(
      REGISTER_AGAIN_CASES.flatMap((c) => [
        { ...c, lookup: "after waiting for the lock" as const },
        { ...c, lookup: "finding its record first" as const },
      ]),
    )(
      "answers a copy sent again when $when, $lookup: $outcome",
      async ({ first, outcome, lookup }) => {
        const windowMs = UPLOAD_URL_TTL_SECONDS * 1000;
        const ageMs = first.ageMs(windowMs);
        vi.useFakeTimers({ now: Date.parse(waiting.created_at) + ageMs });
        const firstFile = { ...waiting, uploaded: first.file === "uploaded" };
        const stays =
          first.clip === "this" && first.file !== "removed" && first.file !== "none named";
        world.current = clipRow({ clip_files: stays ? [beside, firstFile] : [beside] });
        if (lookup === "after waiting for the lock") world.appliedLookups = [null];
        if (first.recordKept) {
          world.applied.set(KEY, {
            clipId: first.clip === "this" ? clipRow().id : "99999999-9999-4999-8999-999999999999",
            kind: first.otherWrite ? "delete" : "register_file",
            version: null,
            answer: first.file === "none named" ? null : { file_id: waiting.id },
          });
        }
        const res = await once();
        expect(res.status).toBe(201);
        const { fileId } = await res.json();
        if (outcome === "replayed") {
          expect(fileId).toBe(waiting.id);
          expect(world.uploadLinks).toEqual([
            {
              key: uploadPathOf(waiting.storage_path),
              size: 7,
              seconds: Math.ceil((windowMs - ageMs) / 1000),
            },
          ]);
          expect(world.current?.clip_files).toEqual([beside, firstFile]);
        } else {
          expect(fileId).not.toBe(waiting.id);
          expect(world.uploadLinks).toEqual([
            {
              key: uploadPathOf(`${clipRow().id}/${fileId}`),
              size: 5,
              seconds: UPLOAD_URL_TTL_SECONDS,
            },
          ]);
          expect(world.applied.get(KEY)).toEqual({
            clipId: clipRow().id,
            kind: "register_file",
            version: null,
            answer: { file_id: fileId },
          });
        }
        const registers = lookup === "after waiting for the lock" || outcome === "registers anew";
        expect(registered()).toEqual(
          registers ? [{ write: "registerFile", burn: false, key: KEY, keyId: null }] : [],
        );
      },
    );
  });

  it("passes the file's key id to the database and refuses a mismatch with 409", async () => {
    world.registerResults = ["encryption"];
    await expectRefusal(start(KEY_ID), 409, "fileEncryptionChanged");
    expect(registered()).toEqual([
      { write: "registerFile", burn: false, key: SENT_KEY, keyId: KEY_ID },
    ]);
  });
});

describe("GET /api/clip/files/[fileId]", () => {
  it("returns a download URL the browser can reach", async () => {
    const res = await callRoute(getFileUrl, fileRoute, { method: "GET" });
    expect(await res.json()).toEqual({ url: `https://store.test/${file.storage_path}` });
    expect(world.downloadLinks).toEqual([
      { key: file.storage_path, seconds: DOWNLOAD_URL_TTL_SECONDS },
    ]);
  });

  // [requester, its owner token, its key's proof, the status]
  it.each([
    ["a stranger", false, false, 403],
    ["a stranger with the key", false, true, 200],
    ["the creator", true, false, 403],
    ["the creator with the key", true, true, 200],
  ])(
    "gives %s a file of an encrypted clip only proving its key",
    async (_, owner, proves, status) => {
      world.current = clipRow({ ...IN_SLOTS, clip_files: [file] });
      world.owner = owner;
      const res = await callRoute(getFileUrl, fileRoute, {
        method: "GET",
        headers: proofHeaders(proves),
      });
      expect(res.status).toBe(status);
      if (status === 403) expect(await res.json()).toMatchObject({ code: "keyRequired" });
      expect(world.downloadLinks).toHaveLength(status === 200 ? 1 : 0);
    },
  );

  it("gives a stranger no file of a burn-after-read clip, which only revealing gives", async () => {
    world.current = clipRow({ burn_after_read: true, clip_files: [file] });
    await expectRefusal(
      callRoute(getFileUrl, fileRoute, { method: "GET" }),
      403,
      "deniedReadFiles",
    );
    world.owner = true;
    expect((await callRoute(getFileUrl, fileRoute, { method: "GET" })).status).toBe(200);
    expect(world.downloadLinks).toHaveLength(1);
  });

  it("knows no file still uploading, nor one expired, nor one the clip doesn't hold", async () => {
    world.current = clipRow({ clip_files: [pending] });
    await expectRefusal(callRoute(getFileUrl, fileRoute, { method: "GET" }), 404, "fileNotFound");
    // At its expiry, its clip still live.
    const expiring = fileRow({ expires_at: "2026-06-01T00:00:00.000Z" });
    vi.useFakeTimers({ now: Date.parse("2026-06-01T00:00:00.000Z") });
    world.current = clipRow({ clip_files: [expiring] });
    await expectRefusal(callRoute(getFileUrl, fileRoute, { method: "GET" }), 404, "fileNotFound");
    vi.useRealTimers();
    world.current = clipRow({ clip_files: [] });
    await expectRefusal(callRoute(getFileUrl, fileRoute, { method: "GET" }), 404, "fileNotFound");
    expect(world.downloadLinks).toEqual([]);
  });
});

describe("POST /api/clip/files/[fileId]", () => {
  const confirm = () => callRoute(confirmFileUpload, fileRoute, { headers: shown() });
  const oversized = LARGEST_STORED + 1;
  const UPLOAD = uploadPathOf(pending.storage_path);
  /** The attempts' ids, in the order the route draws them, and the keys each copies to. */
  const FIRST_ATTEMPT = "33333333-3333-4333-8333-333333333333";
  const SECOND_ATTEMPT = "44444444-4444-4444-8444-444444444444";
  const FIRST_COPY = copyPathOf(pending.storage_path, FIRST_ATTEMPT);
  const SECOND_COPY = copyPathOf(pending.storage_path, SECOND_ATTEMPT);
  /** Runs `hook` at the second write the doubles see, the first being the copy's start. */
  const atSecondWrite = (hook: () => void) => {
    world.beforeWrite = () => {
      world.beforeWrite = hook;
    };
  };

  beforeEach(() => {
    world.current = clipRow({ clip_files: [pending] });
    queueAsRegistered(pending);
    const ids = [FIRST_ATTEMPT, SECOND_ATTEMPT];
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      const id = ids.shift();
      if (id === undefined) throw new Error("A test drew more attempts than it named");
      return id as ReturnType<typeof crypto.randomUUID>;
    });
  });

  it("confirms with the size actually stored, to expire the site's days from now", async () => {
    vi.useFakeTimers({ now: NOW });
    world.storedSize = 1234;
    const body = await (await confirm()).json();
    expect(body.file).toMatchObject({ size: 1234, expiresAt: EXPIRES_AT });
    // The version attaching moved the clip to, so the page holds it.
    expect(body.clip).toEqual({ createdAt: clipRow().created_at, version: 2 });
    expect(world.current?.clip_files).toEqual([
      { ...pending, storage_path: FIRST_COPY, uploaded: true, size: 1234, expires_at: EXPIRES_AT },
    ]);
    expect(world.announced).toEqual([{ event: "changed", payload: {} }]);
    expect(world.announcedTo).toEqual([CLIP_CHANNEL]);
  });

  it("copies the upload to a key of its own, queued first, and records that key as the file's", async () => {
    world.storedSize = 1234;
    expect((await confirm()).status).toBe(200);
    expect(world.authorized.map(({ write }) => write)).toEqual(["beginFileCopy", "confirmFile"]);
    expect(world.copiedObjects).toEqual([{ from: UPLOAD, to: FIRST_COPY }]);
    expect(world.sizesAsked).toEqual([UPLOAD, FIRST_COPY]);
    expect(world.current?.clip_files[0]?.storage_path).toBe(FIRST_COPY);
  });

  it("queues its copy until it can no longer land, past an upload's deadline that is nearer", async () => {
    vi.useFakeTimers({ now: NOW });
    const soon = { ...pending, confirm_by: new Date(NOW + 1000).toISOString() };
    world.current = clipRow({ clip_files: [soon] });
    let due: Date | undefined;
    atSecondWrite(() => (due = world.queuedObjects.get(FIRST_COPY)));
    expect((await confirm()).status).toBe(200);
    expect(due).toEqual(new Date(NOW + COPY_LANDS_WITHIN_SECONDS * 1000));
  });

  it("records the copy's size, which the link may have changed since the upload was measured", async () => {
    world.nextSizes = [5, 7];
    expect((await (await confirm()).json()).file.size).toBe(7);
    expect(world.current?.clip_files[0]?.size).toBe(7);
  });

  it("refuses a copy grown past the site's limit since the upload was measured", async () => {
    world.nextSizes = [5, oversized];
    await expectRefusal(confirm(), 413, "fileTooLarge");
    expect(world.current?.clip_files).toEqual([]);
    // The upload goes with the row, the copy as one no row names.
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[UPLOAD], [FIRST_COPY]]);
    expect(world.announced).toEqual([]);
  });

  it("leaves a file whose copy grew alone for a stranger once the clip burns, deleting the copy", async () => {
    world.nextSizes = [5, oversized];
    atSecondWrite(() => writeConcurrently({ burn_after_read: true }));
    await expectRefusal(confirm(), 403, "deniedAttachFiles");
    expect(world.current?.clip_files).toEqual([pending]);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY]]);
    // Read again at the refused removal, confirming nothing.
    expect(world.authorized.map(({ write }) => write)).toEqual([
      "beginFileCopy",
      "removePendingFile",
    ]);
  });

  describe("when another confirmation stores the file as this one finds it too large", () => {
    const RACED = copyPathOf(pending.storage_path, "55555555-5555-4555-8555-555555555555");
    const stored = { ...pending, storage_path: RACED, uploaded: true, size: 5 };
    const storedFile = { ...stored, expires_at: "2099-01-01T00:00:00.000Z" };
    const storeConcurrently = () => writeConcurrently({ clip_files: [storedFile] });

    it.each([
      {
        measured: "the upload",
        // Too large at once: the removal is this request's first write.
        setUp: () => {
          world.storedSize = oversized;
          world.beforeWrite = storeConcurrently;
        },
        deleted: [],
      },
      {
        measured: "its copy",
        // Grown past the limit once copied: the removal follows the copy's start. Its own copy
        // and the upload it copied go, as after any confirmation that copied.
        setUp: () => {
          world.nextSizes = [5, oversized];
          atSecondWrite(storeConcurrently);
        },
        deleted: [[FIRST_COPY], [UPLOAD]],
      },
    ])("keeps the file stored, measuring $measured, and answers it", async (c) => {
      c.setUp();
      const res = await confirm();
      expect(res.status).toBe(200);
      expect((await res.json()).file).toMatchObject({ id: pending.id, size: 5 });
      expect(world.current?.clip_files).toEqual([storedFile]);
      expect(world.deletedObjects.map(({ keys }) => keys)).toEqual(c.deleted);
      // Refused as pending only, then read again and returned as stored.
      const writes = world.authorized.map(({ write }) => write);
      expect(writes.slice(-2)).toEqual(["removePendingFile", "confirmFile"]);
    });
  });

  it("keeps the file the first confirmation stored when a second races it", async () => {
    world.storedSize = 1234;
    const [first, second] = await Promise.all([confirm(), confirm()]);
    const [firstBody, secondBody] = [await first?.json(), await second?.json()];
    // Both copied the upload; the one the database took first is the file, the other's copy goes.
    expect(world.copiedObjects).toEqual([
      { from: UPLOAD, to: FIRST_COPY },
      { from: UPLOAD, to: SECOND_COPY },
    ]);
    expect(world.current?.clip_files).toEqual([
      {
        ...pending,
        storage_path: FIRST_COPY,
        uploaded: true,
        size: 1234,
        expires_at: expect.any(String),
      },
    ]);
    expect(secondBody).toEqual(firstBody);
    expect(world.deletedObjects.map(({ keys }) => keys)).toContainEqual([SECOND_COPY]);
    expect(world.deletedObjects.flatMap(({ keys }) => keys)).not.toContain(FIRST_COPY);
    expect(world.announced).toHaveLength(2);
  });

  it("deletes the copy of an attempt the clip moved under, keeping the one recorded", async () => {
    world.owner = true;
    atSecondWrite(() => writeConcurrently({ burn_after_read: true }));
    expect((await confirm()).status).toBe(200);
    expect(world.copiedObjects.map(({ to }) => to)).toEqual([FIRST_COPY, SECOND_COPY]);
    expect(world.current?.clip_files[0]?.storage_path).toBe(SECOND_COPY);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY], [UPLOAD]]);
  });

  it("deletes an earlier attempt's copy, answered, when a later attempt fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    world.owner = true;
    atSecondWrite(() => writeConcurrently({ burn_after_read: true }));
    // The upload and the first copy, then the upload again and a second copy the store lost.
    world.nextSizes = [5, 5, 5, null];
    expect((await confirm()).status).toBe(500);
    expect(world.current?.clip_files).toEqual([pending]);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY, SECOND_COPY]]);
  });

  it("copies nothing for a file confirmed already, whatever its link wrote since", async () => {
    const confirmed = { ...pending, uploaded: true, size: 5, expires_at: file.expires_at };
    world.current = clipRow({ clip_files: [confirmed] });
    world.storedSize = 9999;
    const body = await (await confirm()).json();
    expect(body.file.size).toBe(5);
    expect(world.copiedObjects).toEqual([]);
    expect(world.authorized.map(({ write }) => write)).toEqual(["confirmFile"]);
  });

  it("copies nothing for a file another request confirmed since it was read", async () => {
    const confirmed = { ...pending, uploaded: true, size: 5, expires_at: file.expires_at };
    world.beforeWrite = () => writeConcurrently({ clip_files: [confirmed] });
    expect((await (await confirm()).json()).file.size).toBe(5);
    expect(world.copiedObjects).toEqual([]);
    expect(world.deletedObjects).toEqual([]);
  });

  it("deletes nothing it didn't copy when a file confirmed already is removed meanwhile", async () => {
    const confirmed = { ...pending, uploaded: true, size: 5, expires_at: file.expires_at };
    world.current = clipRow({ clip_files: [confirmed] });
    world.beforeWrite = () => {
      if (world.current) world.current = { ...world.current, clip_files: [] };
    };
    await expectRefusal(confirm(), 404, "fileNotFound");
    expect(world.copiedObjects).toEqual([]);
    expect(world.deletedObjects).toEqual([]);
  });

  it("confirms nothing when the copy fails, its key deleted but kept queued", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    world.uncopyable.add(UPLOAD);
    expect((await confirm()).status).toBe(500);
    expect(world.current?.clip_files).toEqual([pending]);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY]]);
    // A copy the store didn't report done may be written after the deletion: cleanup deletes it.
    expect(world.queuedObjects.get(FIRST_COPY)).toEqual(new Date(pending.confirm_by));
    expect(world.announced).toEqual([]);
  });

  it("forgets a copy the store made, once deleted: it no longer counts toward the room", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    world.nextSizes = [5, null];
    expect((await confirm()).status).toBe(500);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY]]);
    expect(world.queuedObjects.has(FIRST_COPY)).toBe(false);
  });

  it("leaves a copy it couldn't delete queued for the cleanup, as it was before the copy", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ now: NOW });
    world.nextSizes = [5, null];
    world.undeletable.add(FIRST_COPY);
    expect((await confirm()).status).toBe(500);
    expect(world.queuedObjects.get(FIRST_COPY)).toEqual(
      new Date(Math.max(Date.parse(pending.confirm_by), NOW + FAILED_DELETE_DELAY_S * 1000)),
    );
  });

  it("keeps its copy when the confirmation's answer is lost, as the file may be stored there", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    world.confirmAnswerLost = true;
    expect((await confirm()).status).toBe(500);
    // Committed before the response was lost: the copy is the file's only object.
    expect(world.current?.clip_files[0]?.storage_path).toBe(FIRST_COPY);
    expect(world.deletedObjects).toEqual([]);
    // Retried, it returns the file as stored.
    expect((await (await confirm()).json()).file.id).toBe(pending.id);
    expect(world.current?.clip_files[0]?.storage_path).toBe(FIRST_COPY);
  });

  it("confirms nothing when the store has lost the copy it just made", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    world.nextSizes = [5, null];
    expect((await confirm()).status).toBe(500);
    expect(world.current?.clip_files).toEqual([pending]);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY]]);
  });

  it("keeps a file of exactly the largest size the site stores", async () => {
    vi.useFakeTimers({ now: NOW });
    world.storedSize = LARGEST_STORED;
    expect((await (await confirm()).json()).file.size).toBe(LARGEST_STORED);
    expect(world.current?.clip_files).toEqual([
      {
        ...pending,
        storage_path: FIRST_COPY,
        uploaded: true,
        size: LARGEST_STORED,
        expires_at: EXPIRES_AT,
      },
    ]);
    // Only the upload's object goes, copied first: never the file's.
    expect(world.deletedObjects).toEqual([{ keys: [UPLOAD], afterAuthorized: 2 }]);
  });

  it("deletes the upload once confirmed, its tombstone kept in case that fails", async () => {
    expect((await confirm()).status).toBe(200);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[UPLOAD]]);
    expect(world.queuedObjects.get(UPLOAD)).toEqual(uploadObjectDue(pending));
  });

  it("lifts the tombstone of the copy it records", async () => {
    expect((await confirm()).status).toBe(200);
    expect(world.queuedObjects.has(FIRST_COPY)).toBe(false);
  });

  it("says the file is gone when another request removed it while confirming", async () => {
    world.beforeWrite = () => writeConcurrently({ clip_files: [] });
    await expectRefusal(confirm(), 404, "fileNotFound");
    expect(world.current?.clip_files).toEqual([]);
    expect(world.authorized.map(({ write }) => write)).toEqual(["beginFileCopy"]);
    expect(world.copiedObjects).toEqual([]);
    expect(world.announced).toEqual([]);
  });

  it("deletes its copy when another request removed the file while it copied", async () => {
    atSecondWrite(() => writeConcurrently({ clip_files: [] }));
    await expectRefusal(confirm(), 404, "fileNotFound");
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY]]);
    expect(world.announced).toEqual([]);
  });

  it("reports an upload that never reached storage", async () => {
    world.storedSize = null;
    await expectRefusal(confirm(), 409, "uploadMissing");
    expect(world.authorized).toEqual([]);
  });

  it("deletes an oversized object instead of keeping it", async () => {
    world.storedSize = oversized;
    await expectRefusal(confirm(), 413, "fileTooLarge");
    expect(world.authorized).toEqual([{ write: "removePendingFile", burn: false }]);
    expect(world.current?.clip_files).toEqual([]);
    // Its upload deleted, never copied; queued first, so it goes even if deleting it now fails.
    expect(world.deletedObjects).toEqual([{ keys: [UPLOAD], afterAuthorized: 1 }]);
    expect(world.copiedObjects).toEqual([]);
    expect(world.announced).toEqual([]);
  });

  it("leaves an oversized object alone for a stranger once the clip burns", async () => {
    world.storedSize = oversized;
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    await expectRefusal(confirm(), 403, "deniedAttachFiles");
    expect(world.deletedObjects).toEqual([]);
    expect(world.current?.clip_files).toEqual([pending]);
    expect(world.authorized.map(({ write }) => write)).toEqual(["removePendingFile"]);
  });

  it("asks for the file again past its deadline, copying nothing", async () => {
    const late = { ...pending, confirm_by: new Date(Date.now() - 1).toISOString() };
    world.current = clipRow({ clip_files: [late] });
    await expectRefusal(confirm(), 410, "uploadExpired");
    expect(world.current?.clip_files).toEqual([late]);
    // Refused by the copy's start: nothing is confirmed.
    expect(world.authorized.map(({ write }) => write)).toEqual(["beginFileCopy"]);
    expect(world.copiedObjects).toEqual([]);
    expect(world.queuedObjects.has(FIRST_COPY)).toBe(false);
    expect(world.announced).toEqual([]);
  });

  it("asks for the file again once the cleanup claimed its copy, deleting it", async () => {
    atSecondWrite(() => world.claimedObjects.add(FIRST_COPY));
    await expectRefusal(confirm(), 410, "uploadExpired");
    expect(world.current?.clip_files).toEqual([pending]);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[FIRST_COPY]]);
    expect(world.announced).toEqual([]);
  });

  it("asks for the file again once the cleanup forgot its copy", async () => {
    atSecondWrite(() => world.queuedObjects.delete(FIRST_COPY));
    await expectRefusal(confirm(), 410, "uploadExpired");
    expect(world.current?.clip_files).toEqual([pending]);
    expect(world.announced).toEqual([]);
  });

  it("authorizes again when the clip changed, and refuses a stranger once it burns", async () => {
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    await expectRefusal(confirm(), 403, "deniedAttachFiles");
    // The second read was refused before any change.
    expect(world.authorized).toEqual([{ write: "beginFileCopy", burn: false }]);
    expect(world.copiedObjects).toEqual([]);
    expect(world.announced).toEqual([]);
  });

  it("rejects malformed file ids", async () => {
    const res = await callRoute(
      confirmFileUpload,
      { slug: "my-clip", fileId: "../etc" },
      { headers: shown() },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid file id" });
    expect(world.authorized).toEqual([]);
  });
});

describe("a host that runs without a file store", () => {
  const file5 = { name: "a", mime: "", size: 5, keyId: null, wrappedKey: null };
  beforeEach(() => {
    world.hasFileStore = false;
    world.owner = true;
  });

  it.each([
    [
      "an upload, registering nothing",
      () =>
        callRoute(startFileUpload, { slug: "my-clip" }, { body: file5, headers: keyed(shown()) }),
    ],
    [
      "a confirmation, asking the store nothing",
      () => {
        world.current = clipRow({ clip_files: [pending] });
        return callRoute(confirmFileUpload, fileRoute, { headers: shown() });
      },
    ],
    ["a download", () => callRoute(getFileUrl, fileRoute, { method: "GET" })],
  ])("refuses %s, as filesOff", async (_, ask) => {
    const res = ask();
    const before = world.current;
    await expectRefusal(res, 409, "filesOff");
    expect(world.current).toEqual(before);
    expect(world.authorized).toEqual([]);
    expect([world.uploadLinks, world.downloadLinks, world.sizesAsked]).toEqual([[], [], []]);
  });

  it("removes a file stored before, its object queued and left in the store", async () => {
    const res = await callRoute(removeFile, fileRoute, { method: "DELETE", headers: shown() });
    expect(res.status).toBe(200);
    expect(world.current?.clip_files).toEqual([]);
    expect(world.deletedObjects).toEqual([]);
    expect(world.queuedObjects.has(file.storage_path)).toBe(true);
  });
});

describe("a change to a file that names no clip", () => {
  const body = { name: "a", mime: "", size: 5, keyId: null };

  it.each([
    [
      "registers",
      () => callRoute(startFileUpload, { slug: "my-clip" }, { body, headers: keyed() }),
    ],
    ["confirms", () => callRoute(confirmFileUpload, fileRoute)],
    ["removes", () => callRoute(removeFile, fileRoute, { method: "DELETE" })],
  ])("%s nothing", async (_, send) => {
    const res = await send();
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `${CLIP_CREATED_AT_HEADER} is required` });
    expect(world.authorized).toEqual([]);
  });
});

describe("confirming or removing a file on a clip made again under the name", () => {
  const headers = { [CLIP_CREATED_AT_HEADER]: "2025-12-30T00:00:00.000Z" };

  it("confirms nothing", async () => {
    await expectRefusal(callRoute(confirmFileUpload, fileRoute, { headers }), 409, "replaced");
    expect(world.authorized).toEqual([]);
  });
});

describe("DELETE /api/clip/files/[fileId]", () => {
  const remove = () => callRoute(removeFile, fileRoute, { method: "DELETE", headers: shown() });

  it("removes the file", async () => {
    expect(await (await remove()).json()).toEqual({
      ok: true,
      clip: { createdAt: clipRow().created_at, version: 2 },
    });
    expect(world.current?.clip_files).toEqual([]);
    expect(world.announced).toEqual([{ event: "changed", payload: {} }]);
    expect(world.announcedTo).toEqual([CLIP_CHANNEL]);
  });

  it("authorizes again when the clip changed, and refuses a stranger once it burns", async () => {
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    await expectRefusal(remove(), 403, "deniedAttachFiles");
    expect(world.authorized).toEqual([{ write: "removeFile", burn: false }]);
    expect(world.current?.clip_files).toEqual([file]);
    expect(world.announced).toEqual([]);
  });

  it("says the file is gone when another request removed it first", async () => {
    world.beforeWrite = () => writeConcurrently({ clip_files: [] });
    await expectRefusal(remove(), 404, "fileNotFound");
    expect(world.announced).toEqual([]);
    expect(world.deletedObjects).toEqual([]);
  });

  it("deletes a removed file's object at once, so its room is free before the cleanup", async () => {
    expect((await remove()).status).toBe(200);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[file.storage_path]]);
    expect(world.queuedObjects.has(file.storage_path)).toBe(false);
  });

  it("leaves an object it couldn't delete queued for the cleanup", async () => {
    vi.useFakeTimers({ now: NOW });
    world.undeletable.add(file.storage_path);
    expect((await remove()).status).toBe(200);
    expect(world.queuedObjects.get(file.storage_path)).toEqual(
      new Date(NOW + FAILED_DELETE_DELAY_S * 1000),
    );
  });

  it("leaves a pending upload's object queued, as an upload begun with its link may still land", async () => {
    world.current = clipRow({ clip_files: [pending] });
    queueAsRegistered(pending);
    expect((await remove()).status).toBe(200);
    expect(world.deletedObjects).toEqual([]);
    expect(world.queuedObjects.get(uploadPathOf(pending.storage_path))).toEqual(
      uploadObjectDue(pending),
    );
  });
});
