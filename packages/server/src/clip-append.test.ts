import {
  BROADCAST_MAX_BYTES,
  MAX_LOG_UPDATES,
  MAX_STORED_CRDT_STATE_BYTES,
} from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { randomOwnerToken } from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { MAX_CHANGE_ATTEMPTS } from "./fresh-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, expectRefusal, fileRow, TO_CLIP_ROW } from "./test/clip-fixtures.ts";
import { resetWorld, world, writeConcurrently } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";

const SALT = "AAAAAAAAAAAAAAAAAAAAAA==";
const OTHER_SALT = "BBBBBBBBBBBBBBBBBBBBBB==";
const SAVE_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_SAVE_ID = "44444444-4444-4444-8444-444444444444";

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

beforeEach(resetWorld);

describe("PUT /api/clip with an update to append", () => {
  const appended = {
    update: "dXBk",
    baseVersion: 1,
    baseCreatedAt: "2026-01-01T00:00:00.000Z",
    mustExist: true,
    expectSalt: null,
  };

  it("answers with the files as of the version the append moved the clip to", async () => {
    world.current = clipRow({ clip_files: [fileRow({ id: "removed" })] }); // as the route read it
    world.appendResults = [
      {
        status: "ok",
        // Another device removed that file and attached this one before the append landed.
        clip: clipRow({ version: 4, clip_files: [fileRow({ id: "attached" })] }),
        missed: [],
        log: { updates: 1, bytes: 4 },
      },
    ];
    const body = await (await putClip(appended)).json();
    expect(body.clip.files.map((f: { id: string }) => f.id)).toEqual(["attached"]);
  });

  it("appends it after the version it merged, answering what others saved since", async () => {
    world.appendResults = [
      {
        status: "ok",
        clip: clipRow({ version: 4 }),
        missed: [
          { seq: 2, crdt_update: "b25l" },
          { seq: 3, crdt_update: "dHdv" },
        ],
        log: { updates: 3, bytes: 12 },
      },
    ];
    const res = await putClip(appended);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      created: false,
      clip: { version: 4 },
      missed: ["b25l", "dHdv"],
      log: { updates: 3, bytes: 12 },
    });
    expect(body.clip).not.toHaveProperty("content");
    expect(world.appends[0]?.append).toEqual({
      salt: null,
      after: 1,
      update: "dXBk",
      maxUpdates: MAX_LOG_UPDATES,
      maxBytes: MAX_STORED_CRDT_STATE_BYTES,
      saveId: null,
      beside: null,
    });
    expect(world.updates).toEqual([]);
  });

  it("appends whatever version the clip is at now, since an update merges with any", async () => {
    world.current = clipRow({ version: 7 });
    expect((await putClip(appended)).status).toBe(200);
    expect(world.appends[0]?.append).toMatchObject({ after: 1 });
  });

  it("appends under the key the update names, which the database checks", async () => {
    world.current = clipRow({ encrypted: true, salt: "c2FsdHNhbHRzYWx0c2FsdA==" });
    await putClip({ ...appended, expectSalt: "c2FsdHNhbHRzYWx0c2FsdA==" });
    expect(world.appends[0]?.append).toMatchObject({ salt: "c2FsdHNhbHRzYWx0c2FsdA==" });
    world.appendResults = [{ status: "encryption" }];
    await expectRefusal(
      putClip({ ...appended, expectSalt: "c2FsdHNhbHRzYWx0c2FsdA==" }),
      409,
      "encryption",
    );
  });

  it("refuses words typed on a clip since made again under the name, as stale", async () => {
    world.current = clipRow({ created_at: "2026-02-01T00:00:00.000Z" });
    await expectRefusal(putClip(appended), 409, "stale");
    expect(world.appends).toEqual([]);
  });

  it("lets only the creator append to a burn-after-read clip, telling a stranger nothing", async () => {
    world.current = clipRow({ burn_after_read: true });
    await expectRefusal(putClip(appended), 403, "deniedEdit");
    expect(world.appends).toEqual([]);
    world.owner = true;
    expect((await putClip(appended, { ownerToken: randomOwnerToken() })).status).toBe(200);
  });

  it("authorizes again when burn-after-read changed before the append", async () => {
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    await expectRefusal(putClip(appended), 403, "deniedEdit");
    expect(world.appends).toHaveLength(1);
  });

  it("refuses an append behind the state, with what the device lacks to catch up", async () => {
    const behind = clipRow({
      version: 6,
      crdt_snapshot: "c25hcA==",
      clip_updates: [{ seq: 6, crdt_update: "dHdv" }],
    });
    world.appendResults = [{ status: "behind", clip: behind }];
    const res = await putClip({ ...appended, saveId: SAVE_ID });
    await expectRefusal(Promise.resolve(res.clone()), 409, "stale");
    expect((await res.json()).catchUp).toEqual({
      version: 6,
      createdAt: behind.created_at,
      snapshot: "c25hcA==",
      updates: ["dHdv"],
    });
    expect(world.appends[0]?.append).toMatchObject({ saveId: SAVE_ID, beside: null });
  });

  it("refuses an append behind a state with no snapshot, so the device loads the clip", async () => {
    world.appendResults = [{ status: "behind", clip: clipRow({ version: 6 }) }];
    const res = await putClip(appended);
    expect(await res.json()).not.toHaveProperty("catchUp");
  });

  it("sends a catch-up only under the key the append was sealed with", async () => {
    const behind = clipRow({ version: 6, crdt_snapshot: "c25hcA==", encrypted: true, salt: SALT });
    world.appendResults = [{ status: "behind", clip: behind }];
    const res = await putClip({ ...appended, expectSalt: OTHER_SALT });
    expect(await res.json()).not.toHaveProperty("catchUp");
  });

  it("passes the save in flight beside an append on to the database", async () => {
    await putClip({ ...appended, saveId: SAVE_ID, besideSaveId: OTHER_SAVE_ID });
    expect(world.appends[0]?.append).toMatchObject({ saveId: SAVE_ID, beside: OTHER_SAVE_ID });
  });

  it("asks for the whole text and state once the updates reach their cap", async () => {
    world.appendResults = [{ status: "full" }];
    await expectRefusal(putClip(appended), 409, "logFull");
  });

  it("says the clip is gone when it was deleted before the append", async () => {
    world.appendResults = [{ status: "gone" }];
    await expectRefusal(putClip(appended), 404, "notFound");
  });

  it("gives up with 503 when burn-after-read keeps changing", async () => {
    world.appendResults = Array.from({ length: 10 }, () => ({ status: "changed" as const }));
    await expectRefusal(putClip(appended), 503, "busy");
    expect(world.appends).toHaveLength(MAX_CHANGE_ATTEMPTS);
    expect(world.announced).toEqual([]);
  });

  it("announces every append with the update it stored, for the devices to merge", async () => {
    await putClip({ ...appended, snapshot: "c25hcA==" });
    expect(world.announced).toEqual([
      {
        event: "saved",
        payload: {
          version: 2,
          createdAt: "2026-01-01T00:00:00.000Z",
          encrypted: false,
          update: "dXBk",
        },
      },
    ]);
  });

  it("announces a burn-after-read clip's append without its update", async () => {
    world.owner = true;
    world.current = clipRow({ burn_after_read: true });
    world.appendResults = [
      {
        status: "ok",
        clip: clipRow({ version: 2, burn_after_read: true }),
        missed: [],
        log: { updates: 1, bytes: 4 },
      },
    ];
    await putClip(appended, { ownerToken: randomOwnerToken() });
    expect(world.announced).toEqual([
      {
        event: "saved",
        payload: { version: 2, createdAt: "2026-01-01T00:00:00.000Z", encrypted: false },
      },
    ]);
  });

  it("sends no catch-up to a requester the clip's text, now burn-after-read, isn't for", async () => {
    const behind = clipRow({ version: 6, crdt_snapshot: "c25hcA==", burn_after_read: true });
    world.appendResults = [{ status: "behind", clip: behind }];
    const res = await putClip(appended);
    await expectRefusal(Promise.resolve(res.clone()), 409, "stale");
    expect(await res.json()).not.toHaveProperty("catchUp");
  });

  it("announces an append too large for one message without its update", async () => {
    const large = "A".repeat(BROADCAST_MAX_BYTES + 4);
    await putClip({ ...appended, update: large });
    expect(world.announced).toEqual([
      {
        event: "saved",
        payload: { version: 2, createdAt: "2026-01-01T00:00:00.000Z", encrypted: false },
      },
    ]);
  });

  it.each([
    [{ content: "x" }],
    [{ encrypted: false }],
    [{ burnAfterRead: true }],
    [{ mustExist: undefined }],
    [{ baseVersion: undefined }],
    [{ expectSalt: undefined }],
    [{ baseCreatedAt: undefined }],
    [{ state: "c3Q=" }],
  ])("refuses an update sent with %j", async (extra) => {
    const res = await putClip({ ...appended, ...extra });
    expect(res.status).toBe(400);
    expect(world.appends).toEqual([]);
  });
});

describe("PUT /api/clip with the whole text, and updates past its state", () => {
  const withUpdates = () =>
    clipRow({ version: 3, clip_updates: [{ seq: 3, crdt_update: "b25l" }] });

  it("folds the updates into the state, at the version it moves the clip to", async () => {
    world.current = withUpdates();
    await putClip({ content: "hi", state: "c3Q=", baseVersion: 3, ...TO_CLIP_ROW });
    expect(world.updates[0]).toMatchObject({
      content: "hi",
      crdt_state: "c3Q=",
      snapshot_version: 4,
    });
  });

  it("folds the updates away with text saved without a state, which no update fits", async () => {
    world.current = withUpdates();
    await putClip({ content: "hi", baseVersion: 3, ...TO_CLIP_ROW });
    expect(world.updates[0]).toMatchObject({
      content: "hi",
      crdt_state: null,
      snapshot_version: 4,
    });
  });

  it("announces a save over updates with its snapshot, which holds them", async () => {
    world.current = withUpdates();
    await putClip({
      content: "hi",
      state: "c3Q=",
      snapshot: "c25hcA==",
      baseVersion: 3,
      ...TO_CLIP_ROW,
    });
    expect(world.announced).toEqual([
      {
        event: "saved",
        payload: {
          version: 4,
          createdAt: "2026-01-01T00:00:00.000Z",
          encrypted: false,
          snapshot: "c25hcA==",
        },
      },
    ]);
  });

  it("folds the updates into the text of a new key, so none stays under the old one", async () => {
    world.current = withUpdates();
    world.owner = true;
    const rekey = {
      content: "enc",
      encrypted: true,
      salt: "c2FsdHNhbHRzYWx0c2FsdA==",
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: SAVE_CASE.keyCheck,
      baseVersion: 3,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
    };
    await putClip(rekey, { ownerToken: randomOwnerToken() });
    expect(world.updates[0]).toMatchObject({ encrypted: true, snapshot_version: 4 });
  });
});
