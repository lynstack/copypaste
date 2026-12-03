import type * as DbModule from "@copypaste/db/queries";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, expectRefusal, TO_CLIP_ROW } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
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

describe("PUT /api/clip changing a setting", () => {
  it("counts a burn-after-read change that sets the value it had, so an older one can't land after", async () => {
    world.owner = true;
    world.current = clipRow({ burn_after_read: true, burn_version: 3 });
    await putClip({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 3,
    });
    expect(world.updates).toEqual([expect.objectContaining({ burn_version: 4 })]);
  });

  it("tells a stranger on a sealed clip only that it may not change the setting, whatever its version", async () => {
    world.current = clipRow({ burn_after_read: true, burn_version: 3 });
    const res = await putClip({
      burnAfterRead: false,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 2,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "deniedChangeBurn" });
  });

  it("refuses a baseBurnVersion sent without a burn-after-read change", async () => {
    expect((await putClip({ content: "x", ...TO_CLIP_ROW, baseBurnVersion: 1 })).status).toBe(400);
  });

  it("refuses a burn-after-read change chosen on an older version, saying it is stale", async () => {
    world.owner = true;
    world.current = clipRow({ version: 5 });
    const res = await putClip({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 0,
      baseVersion: 4,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "stale" });
    expect(world.updates).toEqual([]);
  });

  it("refuses a stranger sending burn-after-read even as it is, since every change counts", async () => {
    world.current = clipRow({ burn_after_read: false });
    const asItIs = {
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      burnAfterRead: false,
      baseBurnVersion: 0,
    };
    await expectRefusal(putClip(asItIs), 403, "deniedChangeBurn");
    expect(world.updates).toEqual([]);
    world.owner = true;
    expect((await putClip(asItIs)).status).toBe(200);
  });
});
