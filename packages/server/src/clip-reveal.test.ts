import { BURN_FILE_GRACE_MINUTES } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { CLIP_CREATED_AT_HEADER, IDEMPOTENCY_KEY_HEADER } from "@copypaste/protocol/api";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { hashSecret } from "./hashed-secret.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  fileRow,
  expectRefusal,
  IN_SLOTS,
  keyed,
  proofHeaders,
  SENT_KEY,
} from "./test/clip-fixtures.ts";
import { resetWorld, world, writeConcurrently } from "./test/clip-route-world.ts";
import { testDeps } from "./test/test-deps.ts";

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
const { revealClip } = createApiRoutes(deps);

/** A sealed clip, with a file. */
const sealed = clipRow({ burn_after_read: true, clip_files: [fileRow()] });
const fileLink = `https://store.test/${fileRow().storage_path}`;

/**
 * Reveals as the page does, naming the clip it shows under `SENT_KEY` unless `headers` name
 * others, under the key it was shown (`expectKeyId`, null by default, as `sealed`, a
 * burn-after-read clip, has no key).
 */
const reveal = (headers: Record<string, string> = {}, expectKeyId: string | null = null) =>
  callRoute(
    revealClip,
    { slug: "my-clip" },
    {
      body: { expectKeyId },
      headers: { ...keyed({ [CLIP_CREATED_AT_HEADER]: sealed.created_at }), ...headers },
    },
  );

beforeEach(() => {
  resetWorld();
  world.current = sealed;
});

describe("POST /api/clip/reveal", () => {
  it("burns the clip for the first reader and returns its content and files", async () => {
    const now = Date.parse("2026-03-01T12:00:00.000Z");
    vi.useFakeTimers({ now, toFake: ["Date"] });
    const body = await (await reveal()).json();
    expect(body).toMatchObject({ burned: true, clip: { content: "hello", isOwner: false } });
    expect(body.clip.files.map((f: { url?: string }) => f.url)).toEqual([fileLink]);
    // Signed once, before the burn, to last as long as the file objects do.
    const grace = { key: fileRow().storage_path, seconds: BURN_FILE_GRACE_MINUTES * 60 };
    expect(world.downloadLinks).toEqual([grace]);
    // File objects outlive the clip for the download grace period.
    const filesUntil = new Date(now + BURN_FILE_GRACE_MINUTES * 60_000);
    expect(world.burns).toEqual([
      { clipId: sealed.id, expectKeyId: null, deleteAfter: filesUntil, key: SENT_KEY },
    ]);
    expect(world.current).toBeNull();
    // Queued, not deleted: the reader downloads the files after the clip is gone.
    expect(world.deletedObjects).toEqual([]);
    expect(world.queuedObjects).toEqual(new Map([[fileRow().storage_path, filesUntil]]));
  });

  it("gives the reader of a burned clip everything its text is made of: state and updates", async () => {
    world.current = clipRow({
      burn_after_read: true,
      crdt_state: "c3RhdGU=",
      clip_updates: [{ seq: 2, crdt_update: "dXBk" }],
    });
    const body = await (await reveal()).json();
    expect(body).toMatchObject({
      burned: true,
      clip: { content: "hello", state: "c3RhdGU=", updates: ["dXBk"] },
    });
  });

  it("gives the CRDT state to whoever may go on editing the clip", async () => {
    world.current = clipRow({ burn_after_read: true, crdt_state: "c3RhdGU=" });
    world.owner = true;
    expect((await (await reveal()).json()).clip.state).toBe("c3RhdGU=");
    world.owner = false;
    world.beforeWrite = () => writeConcurrently({ burn_after_read: false });
    expect((await (await reveal()).json()).clip.state).toBe("c3RhdGU=");
  });

  it("burns nothing for a reveal that names no clip", async () => {
    const res = await callRoute(revealClip, { slug: "my-clip" }, { headers: keyed() });
    expect(res.status).toBe(400);
    expect(world.burns).toEqual([]);
  });

  it("burns nothing for a reveal sent with no Idempotency-Key, refused with 400", async () => {
    const res = await callRoute(
      revealClip,
      { slug: "my-clip" },
      { body: { expectKeyId: null }, headers: { [CLIP_CREATED_AT_HEADER]: sealed.created_at } },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `Send an ${IDEMPOTENCY_KEY_HEADER} header` });
    expect(world.burns).toEqual([]);
    expect(world.current).toBe(sealed);
  });

  it("burns nothing for a reveal that names no key", async () => {
    const res = await callRoute(
      revealClip,
      { slug: "my-clip" },
      { headers: keyed({ [CLIP_CREATED_AT_HEADER]: sealed.created_at }) },
    );
    expect(res.status).toBe(400);
    expect(world.burns).toEqual([]);
    expect(world.current).toBe(sealed);
  });

  it("burns a clip under the key the reader checked its passphrase against", async () => {
    world.current = clipRow({ ...IN_SLOTS, burn_after_read: true });
    const res = await reveal(proofHeaders(true), SAVE_CASE.keyId);
    expect(await res.json()).toMatchObject({ burned: true });
    expect(world.current).toBeNull();
  });

  it.each([
    ["a new key", SAVE_CASE.newKeyId, SAVE_CASE.keyId],
    ["encryption turned off", null, SAVE_CASE.keyId],
    ["encryption turned on", SAVE_CASE.keyId, null],
  ])(
    "refuses a clip under %s since the reader checked, burning nothing",
    async (_case, keyId, expectKeyId) => {
      const now = clipRow({ burn_after_read: true, ...(keyId === null ? {} : IN_SLOTS) });
      world.current = { ...now, key_id: keyId };
      await expectRefusal(reveal(proofHeaders(true), expectKeyId), 409, "encryption");
      expect(world.current).toEqual({ ...now, key_id: keyId });
      expect(world.announced).toEqual([]);
    },
  );

  it("gives nothing to a reader who lost the race", async () => {
    world.beforeWrite = () => (world.current = null);
    await expectRefusal(reveal(), 404, "alreadyRevealed");
    expect(world.announced).toEqual([]);
  });

  it("gives the reader the clip as it was deleted, with a save that landed after the read", async () => {
    world.beforeWrite = () => writeConcurrently({ content: "saved meanwhile" });
    expect((await (await reveal()).json()).clip.content).toBe("saved meanwhile");
  });

  it("keeps a clip whose burn-after-read was turned off before it could burn", async () => {
    world.beforeWrite = () => writeConcurrently({ burn_after_read: false });
    const body = await (await reveal()).json();
    expect(body.burned).toBe(false);
    expect(body.clip.isOwner).toBe(false);
    expect(body.clip.files).toHaveLength(1);
    expect(world.current).toMatchObject({ id: sealed.id, burn_after_read: false });
    expect(world.announced).toEqual([]);
  });

  it("burns nothing of a clip holding files on a host that runs without a file store", async () => {
    world.hasFileStore = false;
    await expectRefusal(reveal(), 409, "filesOff");
    expect(world.burns).toEqual([]);
    expect(world.current).toBe(sealed);
    expect(world.announced).toEqual([]);
  });

  it("burns a clip holding no file on a host that runs without a file store", async () => {
    world.hasFileStore = false;
    world.current = { ...sealed, clip_files: [] };
    const body = await (await reveal()).json();
    expect(body).toMatchObject({ burned: true, clip: { content: "hello", files: [] } });
    expect(world.current).toBeNull();
  });

  it("burns nothing when a file's download link can't be signed", async () => {
    world.unsignable.add(fileRow().storage_path);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await reveal()).status).toBe(500);
    expect(world.burns).toEqual([]);
    expect(world.current).toBe(sealed);
  });

  it("links a file confirmed between the read and the burn, or leaves it unlinked", async () => {
    const late = fileRow({ id: "33333333-3333-4333-8333-333333333333", storage_path: "late" });
    world.beforeWrite = () => writeConcurrently({ clip_files: [fileRow(), late] });
    let files = (await (await reveal()).json()).clip.files;
    expect(files.map((f: { url?: string }) => f.url)).toEqual([
      fileLink,
      "https://store.test/late",
    ]);

    world.current = sealed;
    world.unsignable.add("late");
    world.beforeWrite = () => writeConcurrently({ clip_files: [fileRow(), late] });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = await (await reveal()).json();
    expect(body.clip.content).toBe("hello");
    files = body.clip.files;
    expect(files.map((f: { url?: string }) => f.url)).toEqual([fileLink, undefined]);
    const line = JSON.parse(defined(logged.mock.calls[0])[0] as string);
    expect(line).toMatchObject({
      "event.name": "burn_link_failed",
      message: "Couldn't sign a burn-after-read clip's file links",
    });
    expect(defined(logged.mock.calls[0])[0]).not.toContain("storage is down");
  });

  it("burns an encrypted clip, found locked, for a stranger proving its key, and no other", async () => {
    world.current = clipRow({ ...IN_SLOTS, burn_after_read: true });
    const { getClip } = createApiRoutes(deps);
    const shown = await (await callRoute(getClip, { slug: "my-clip" }, { method: "GET" })).json();
    expect(shown.clip).toMatchObject({ locked: true, keyId: SAVE_CASE.keyId });
    await expectRefusal(reveal({}, shown.clip.keyId), 403, "keyRequired");
    expect(world.burns).toEqual([]);
    const res = await reveal(proofHeaders(true), shown.clip.keyId);
    expect(await res.json()).toMatchObject({
      burned: true,
      clip: { encrypted: true, keySlots: [PASSPHRASE_SLOT, LINK_SLOT] },
    });
    expect(world.current).toBeNull();
    // Loaded for each request's proof: the GET's and the refused reveal's none renew it.
    const proofHash = hashSecret(SAVE_CASE.keyProof);
    expect(world.renewedFor).toEqual([[], [], [proofHash]]);
  });

  describe("sent again under its Idempotency-Key", () => {
    const KEY = "66666666-6666-4666-8666-666666666666";
    const once = () => reveal({ "idempotency-key": KEY });

    it("keeps the key with the burn", async () => {
      await once();
      expect(world.burns).toEqual([
        { clipId: sealed.id, expectKeyId: null, deleteAfter: expect.any(Date), key: KEY },
      ]);
    });

    it("answers the reader whose answer was lost with the clip as it burned, and its files", async () => {
      const filesDeletedAfter = new Date(Date.now() + 60_000).toISOString();
      world.applied.set(KEY, {
        clipId: sealed.id,
        kind: "reveal",
        version: null,
        answer: { ...sealed, files_deleted_after: filesDeletedAfter },
      });
      world.current = null;
      const res = await once();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toMatchObject({ burned: true, clip: { content: "hello", isOwner: false } });
      expect(body.clip.files[0].url).toBe(fileLink);
      expect(world.burns).toEqual([]);
      expect(world.announced).toEqual([]);
    });

    it.each([
      ["with the time its files have left", 300, [300]],
      ["with no links once its files are gone", 0, []],
      ["with no links when its answer doesn't say when its files go", null, []],
    ])("answers it again %s", async (_, leftSeconds, linkSeconds) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-26T10:00:00Z") });
      const filesDeletedAfter =
        leftSeconds === null
          ? {}
          : { files_deleted_after: new Date(Date.now() + leftSeconds * 1000).toISOString() };
      world.applied.set(KEY, {
        clipId: sealed.id,
        kind: "reveal",
        version: null,
        answer: { ...sealed, ...filesDeletedAfter },
      });
      world.current = null;
      world.downloadLinks.length = 0;
      const body = await (await once()).json();
      expect(body).toMatchObject({ burned: true, clip: { content: "hello" } });
      expect(world.downloadLinks.map((link) => link.seconds)).toEqual(linkSeconds);
      expect(body.clip.files[0].url).toBe(linkSeconds.length > 0 ? fileLink : undefined);
    });

    it("still says it was opened to any other reader, or another clip's burn", async () => {
      world.current = null;
      world.applied.set(KEY, {
        clipId: sealed.id,
        kind: "reveal",
        version: null,
        answer: { ...sealed, slug: "other" },
      });
      await expectRefusal(once(), 404, "notFound");
      await expectRefusal(reveal(), 404, "notFound");
      world.applied.set(KEY, { clipId: "other", kind: "reveal", version: null, answer: sealed });
      await expectRefusal(once(), 404, "notFound");
    });

    it("burns the clip under a key whose record holds no burn", async () => {
      world.applied.set(KEY, { clipId: sealed.id, kind: "save", version: null, answer: null });
      expect(await (await once()).json()).toMatchObject({ burned: true });
      expect(world.burns).toEqual([
        { clipId: sealed.id, expectKeyId: null, deleteAfter: expect.any(Date), key: KEY },
      ]);
      expect(world.current).toBeNull();
    });
  });
});
