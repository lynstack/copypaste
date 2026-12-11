import type * as DbModule from "@copypaste/db/queries";
import {
  CATCH_UP_CASES,
  type CatchUpCaseClip,
  SAVE_CASE,
  SAVE_CASES,
  type SaveCase,
  type SaveCaseClip,
  type SaveCaseOutcome,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, IN_SLOTS, pendingFileRow, proofHeaders } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";
import { TEST_DATABASE_SIZE_LIMIT_BYTES } from "./test/test-deps.ts";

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

/** The clip row a case finds under the name; its files still uploading, which count the same. */
function rowOf(clip: SaveCaseClip) {
  return clipRow({
    version: clip.version,
    created_at: SAVE_CASE.createdAt,
    burn_after_read: clip.burnAfterRead ?? false,
    burn_version: clip.burnVersion ?? 0,
    ...(clip.encrypted ? IN_SLOTS : {}),
    clip_files: Array.from({ length: clip.files ?? 0 }, () => pendingFileRow()),
  });
}

/** What the route responded with, as the cases name it. */
async function outcomeOf(res: Response): Promise<SaveCaseOutcome> {
  if (res.ok) return "saved";
  const { code } = (await res.json()) as { code?: SaveCaseOutcome };
  if (code) return code;
  expect(res.status).toBe(400);
  return "invalid";
}

/** Asserts the save committed once, over the version it found, and was announced on its channel. */
function expectSaved(clip: SaveCaseClip, body: SaveCase["body"]) {
  const row = rowOf(clip);
  if (body.update !== undefined) return expectAppended(row);
  expect(world.updateFilters).toEqual([{ id: row.id, version: clip.version }]);
  expect(world.current).toMatchObject({
    version: clip.version + 1,
    ...(body.content === undefined ? {} : { content: body.content }),
    ...(body.burnAfterRead === undefined
      ? {}
      : { burn_after_read: body.burnAfterRead, burn_version: row.burn_version + 1 }),
    ...(body.encrypted === undefined
      ? {}
      : { encrypted: body.encrypted, key_id: body.encrypted ? body.keyId : null }),
  });
  const changesSetting = body.burnAfterRead !== undefined || body.encrypted !== undefined;
  expect(world.announced).toEqual([
    changesSetting
      ? { event: "changed", payload: {} }
      : { event: "saved", payload: expect.objectContaining({ version: clip.version + 1 }) },
  ]);
  const channel = { id: row.id, burn: row.burn_after_read, encrypted: row.encrypted };
  expect(world.announcedTo).toEqual([{ slug: "my-clip", clip: channel }]);
}

/** Asserts the update was appended once to the clip it found, and announced on its channel. */
function expectAppended(row: ReturnType<typeof rowOf>) {
  expect(world.appends).toEqual([
    { clip: expect.objectContaining({ id: row.id }), append: expect.anything() },
  ]);
  expect(world.current).toMatchObject({ version: row.version + 1 });
  expect(world.announced).toEqual([
    { event: "saved", payload: expect.objectContaining({ version: row.version + 1 }) },
  ]);
}

describe("PUT /api/clip by the save cases", () => {
  it.each(SAVE_CASES)("answers $when: $outcome", async ({ clip, body, site, outcome }) => {
    const found = clip && rowOf(clip);
    world.current = found;
    world.owner = clip?.owner ?? false;
    if (site?.databaseFull) world.databaseBytes = TEST_DATABASE_SIZE_LIMIT_BYTES;
    // An address with nothing left of its day, of one kind or the other: any byte is refused.
    if (site?.addressSpent || site?.addressRewroteItsDay)
      world.addressBudgets = {
        header: "x",
        dailyFileBytes: 0,
        dailyClipBytes: site.addressSpent ? 0 : 1_000_000,
        dailyRewriteBytes: site.addressRewroteItsDay ? 0 : 1_000_000,
        dailyReadBytes: 1_000_000,
        siteDailyReadBytes: null,
      };
    const res = await putClip(body, { headers: proofHeaders(clip?.provesKey) });
    expect(await outcomeOf(res)).toBe(outcome);
    if (outcome === "saved" && clip) return expectSaved(clip, body);
    // Refused before any write: the clip is as it was, and no device hears of it. A write its
    // address's budget refused reached the database, which stored nothing of it.
    const spentOn = (write: "update" | "append") =>
      outcome === "addressBudgetSpent" && clip && (write === "append") === "update" in body ? 1 : 0;
    expect(world.updates.length).toBe(spentOn("update"));
    expect(world.appends.length).toBe(spentOn("append"));
    // A create the database itself refused was tried, and made nothing.
    expect(world.inserts.length).toBe(site && !clip ? 1 : 0);
    expect(world.current).toEqual(found);
    expect(world.announced).toEqual([]);
  });
});

describe("PUT /api/clip by the catch-up cases", () => {
  /** The clip row a case finds: its text saved whole at version 2, then appended to. */
  function caughtUpRow({ stored, appendsSince }: CatchUpCaseClip) {
    const withState = stored === "with state";
    return clipRow({
      version: 2 + appendsSince,
      created_at: SAVE_CASE.createdAt,
      crdt_state: withState ? "U1RBVEU=" : null,
      crdt_snapshot: withState ? "U05BUA==" : null,
      clip_updates: Array.from({ length: appendsSince }, (_, i) => ({
        clip_id: "11111111-1111-4111-8111-111111111111",
        seq: 3 + i,
        crdt_update: "VVBE",
      })),
    });
  }

  it.each(CATCH_UP_CASES)("answers $when", async ({ clip, body, outcome }) => {
    world.current = caughtUpRow(clip);
    world.owner = true;
    const baseVersion = world.current.version - 1;
    const res = await putClip({ ...body, baseVersion });
    const answer = (await res.json()) as { code?: string; catchUp?: { updates: string[] } };
    expect(answer.code).toBe("stale");
    expect(answer.catchUp ? { updates: answer.catchUp.updates.length } : null).toEqual(outcome);
  });
});
