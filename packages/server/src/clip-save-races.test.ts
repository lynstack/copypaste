import type * as DbModule from "@copypaste/db/queries";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { MAX_CHANGE_ATTEMPTS } from "./fresh-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, expectRefusal, TO_CLIP_ROW } from "./test/clip-fixtures.ts";
import { resetWorld, world, writeConcurrently } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";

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

describe("PUT /api/clip when the clip changed between read and write", () => {
  it("re-checks the rules when the clip changed between read and write", async () => {
    // A stranger's write loses the race: meanwhile the creator turned burn-after-read on.
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    await expectRefusal(putClip({ ...TO_CLIP_ROW, content: "sneaky" }), 403, "deniedEdit");
    expect(world.updates).toHaveLength(1); // the second attempt was refused before writing
  });

  it("decides again who the requester is for a clip made again under the name meanwhile", async () => {
    // The creator's create, a text save once it found the name taken, which names no clip, loses
    // the race to a delete and remake.
    world.owner = true;
    world.beforeWrite = () => {
      world.current = clipRow({
        id: "made again",
        owner_token_hash: "theirs",
        burn_after_read: true,
      });
    };
    await expectRefusal(putClip({ content: "mine" }), 403, "deniedEdit");
    expect(world.updates).toHaveLength(1);
  });

  it("retries against the fresh version when allowed", async () => {
    world.beforeWrite = () => writeConcurrently({});
    const res = await putClip({ ...TO_CLIP_ROW, content: "mine" });
    expect(res.status).toBe(200);
    expect(world.updates[1]).toMatchObject({ version: 3 });
  });

  it("writes only over the version it checked, on every attempt", async () => {
    world.beforeWrite = () => writeConcurrently({});
    await putClip({ ...TO_CLIP_ROW, content: "mine" });
    const id = clipRow().id;
    expect(world.updateFilters).toEqual([
      { id, version: 1 },
      { id, version: 2 },
    ]);
  });

  it("gives up with 503 after repeated conflicts", async () => {
    const keepWriting = () => {
      writeConcurrently({});
      world.beforeWrite = keepWriting;
    };
    world.beforeWrite = keepWriting;
    await expectRefusal(putClip({ ...TO_CLIP_ROW, content: "x" }), 503, "busy");
    expect(world.updates).toHaveLength(MAX_CHANGE_ATTEMPTS);
    expect(world.announced).toEqual([]);
  });
});
