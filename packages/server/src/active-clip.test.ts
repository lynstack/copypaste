import type * as DbModule from "@copypaste/db/queries";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  findAndRenewActiveClip,
  findAndRenewActiveClipOrHeldRow,
  findActiveClipWithoutText,
  requireActiveClipWithoutText,
} from "./active-clip.ts";
import { HttpError } from "./http.ts";
import { clipRow, fileRow } from "./test/clip-fixtures.ts";
import { resetWorld, world, writeConcurrently } from "./test/clip-route-world.ts";
import { testDeps } from "./test/test-deps.ts";

vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));

const deps = testDeps();
/** The request each read is for: its address is whose day it spends, where a host keeps one. */
const REQ = new Request("http://test/api");
const NOW = Date.parse("2026-01-01T00:20:00Z");
/** A clip that expired five minutes ago, or one live for ten more. */
const expired = () => clipRow({ expires_at: "2026-01-01T00:15:00Z", clip_files: [fileRow()] });
const live = () => clipRow({ expires_at: "2026-01-01T00:30:00Z" });
/** Another request extends the clip between this one's read and its delete. */
const extendMeanwhile = () => writeConcurrently({ expires_at: "2026-01-01T01:00:00Z" });

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ now: NOW });
});

describe("findAndRenewActiveClip", () => {
  it("answers a live clip, deleting nothing", async () => {
    world.current = live();
    expect(await findAndRenewActiveClip(deps, REQ, "my-clip", { proofHashes: [] })).toEqual(live());
    expect(world.expiredDeletes).toEqual([]);
  });

  it("answers null for a free name", async () => {
    world.current = null;
    expect(await findAndRenewActiveClip(deps, REQ, "my-clip", { proofHashes: [] })).toBeNull();
    expect(world.expiredDeletes).toEqual([]);
  });

  it("deletes an expired clip before answering, so its name can be taken at once", async () => {
    world.current = expired();
    expect(await findAndRenewActiveClip(deps, REQ, "my-clip", { proofHashes: [] })).toBeNull();
    expect(world.expiredDeletes).toEqual([clipRow().id]);
    expect(world.current).toBeNull();
    expect(world.queuedObjects).toEqual(new Map([[fileRow().storage_path, new Date(NOW)]]));
  });

  it("returns a clip the database kept because it was extended meanwhile", async () => {
    world.current = expired();
    world.beforeWrite = extendMeanwhile;
    expect(await findAndRenewActiveClip(deps, REQ, "my-clip", { proofHashes: [] })).toMatchObject({
      expires_at: "2026-01-01T01:00:00Z",
    });
  });
});

describe("findAndRenewActiveClipOrHeldRow", () => {
  const held = { createdAt: clipRow().created_at, version: 1 };

  it("finds only the row of a clip still as held, and the whole clip once it moved on", async () => {
    world.current = live();
    const {
      content: _content,
      crdt_state: _state,
      crdt_snapshot: _snapshot,
      last_save_id: _saveId,
      clip_files: _files,
      clip_updates: _updates,
      ...row
    } = live();
    expect(
      await findAndRenewActiveClipOrHeldRow(deps, REQ, "my-clip", held, { proofHashes: [] }),
    ).toEqual({
      held: true,
      clip: row,
    });
    expect(
      await findAndRenewActiveClipOrHeldRow(
        deps,
        REQ,
        "my-clip",
        { ...held, version: 0 },
        { proofHashes: [] },
      ),
    ).toEqual({
      held: false,
      clip: live(),
    });
    expect(world.expiredDeletes).toEqual([]);
  });

  it("answers null for a free name", async () => {
    world.current = null;
    expect(
      await findAndRenewActiveClipOrHeldRow(deps, REQ, "my-clip", held, { proofHashes: [] }),
    ).toBeNull();
  });

  it("deletes a clip found expired though it was held, and finds nothing", async () => {
    world.current = expired();
    expect(
      await findAndRenewActiveClipOrHeldRow(deps, REQ, "my-clip", held, { proofHashes: [] }),
    ).toBeNull();
    expect(world.expiredDeletes).toEqual([clipRow().id]);
  });

  it("loads whole a held clip extended before the delete could take it", async () => {
    world.current = expired();
    world.beforeWrite = extendMeanwhile;
    expect(
      await findAndRenewActiveClipOrHeldRow(deps, REQ, "my-clip", held, { proofHashes: [] }),
    ).toEqual({
      held: false,
      clip: world.current,
    });
  });

  it("finds again, still as held, a clip renewed alone before the delete could take it", async () => {
    world.current = expired();
    world.beforeWrite = () => {
      world.current = clipRow({ expires_at: "2026-01-01T01:00:00Z" });
    };
    expect(
      await findAndRenewActiveClipOrHeldRow(deps, REQ, "my-clip", held, { proofHashes: [] }),
    ).toMatchObject({
      held: true,
      clip: { expires_at: "2026-01-01T01:00:00Z" },
    });
    expect(world.expiredDeletes).toEqual([clipRow().id]);
  });
});

describe("findActiveClipWithoutText", () => {
  it("answers a live clip without its text, deleting nothing", async () => {
    world.current = live();
    const found = await findActiveClipWithoutText(deps, REQ, "my-clip");
    expect(found).toMatchObject({ id: clipRow().id, has_crdt_state: false, clip_files: [] });
    expect(found).not.toHaveProperty("content");
    expect(world.expiredDeletes).toEqual([]);
  });

  it("deletes an expired clip before answering, so its name can be taken at once", async () => {
    world.current = expired();
    expect(await findActiveClipWithoutText(deps, REQ, "my-clip")).toBeNull();
    expect(world.expiredDeletes).toEqual([clipRow().id]);
    expect(world.current).toBeNull();
  });

  it("returns a clip the database kept because it was extended meanwhile", async () => {
    world.current = expired();
    world.beforeWrite = extendMeanwhile;
    expect(await findActiveClipWithoutText(deps, REQ, "my-clip")).toMatchObject({
      expires_at: "2026-01-01T01:00:00Z",
    });
  });
});

describe("requireActiveClipWithoutText", () => {
  it("answers a live clip without its text", async () => {
    world.current = live();
    expect(await requireActiveClipWithoutText(deps, REQ, "my-clip")).toMatchObject({
      id: clipRow().id,
    });
  });

  it.each([
    ["a free name", () => null],
    ["an expired clip, deleting it", expired],
  ])("refuses %s as not found", async (_case, found) => {
    world.current = found();
    const err = await requireActiveClipWithoutText(deps, REQ, "my-clip").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 404, code: "notFound" });
    expect(world.current).toBeNull();
  });
});
