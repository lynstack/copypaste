import type * as DbModule from "@copypaste/db/queries";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, TO_CLIP_ROW } from "./test/clip-fixtures.ts";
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

describe("announcing changes to the clip's live devices", () => {
  const changed = { event: "changed", payload: {} };

  it("announces a new clip on the free name's channel, so tabs waiting on the name load it", async () => {
    world.current = null;
    await putClip({ content: "hi" });
    expect(world.announced).toEqual([changed]);
    expect(world.announcedTo).toEqual([{ slug: "my-clip", clip: null }]);
  });

  it("announces a save on the channel of the clip it saved, not the name's", async () => {
    world.current = clipRow({ id: "first" });
    await putClip({ content: "x", ...TO_CLIP_ROW });
    expect(world.announcedTo).toEqual([{ slug: "my-clip", clip: { id: "first", burn: false } }]);
  });

  it("always announces a change to burn or encryption, on the channel its devices are on", async () => {
    world.owner = true;
    world.current = clipRow({ id: "first" });
    await putClip({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 0,
    });
    expect(world.announced).toEqual([changed]);
    // The clip's channel before the change: the one a token granted on the normal clip admits.
    expect(world.announcedTo).toEqual([{ slug: "my-clip", clip: { id: "first", burn: false } }]);
  });

  it("announces every text save, never with the text", async () => {
    await putClip({ content: "loud", ...TO_CLIP_ROW });
    expect(world.announced).toEqual([
      {
        event: "saved",
        payload: { version: 2, createdAt: "2026-01-01T00:00:00.000Z", encrypted: false },
      },
    ]);
    expect(JSON.stringify(world.announced)).not.toContain("loud");
  });

  it("passes on the saved doc's snapshot it was sent, but not to a burn-after-read clip", async () => {
    const save = {
      content: "x",
      state: "c3RhdGU=",
      snapshot: "AQID",
      baseVersion: 1,
      ...TO_CLIP_ROW,
    };
    await putClip(save);
    world.owner = true;
    world.current = clipRow({ burn_after_read: true });
    await putClip(save);
    const createdAt = "2026-01-01T00:00:00.000Z";
    expect(world.announced).toEqual([
      { event: "saved", payload: { version: 2, createdAt, encrypted: false, snapshot: "AQID" } },
      { event: "saved", payload: { version: 2, createdAt, encrypted: false } },
    ]);
  });

  it("announces nothing for a save of neither text nor a setting", async () => {
    expect((await putClip({ ...TO_CLIP_ROW, expectSalt: null })).status).toBe(200);
    expect(world.announced).toEqual([]);
  });

  it("announces nothing for a refused save", async () => {
    await putClip({ ...TO_CLIP_ROW, content: "x", expectSalt: "AAAAAAAAAAAAAAAAAAAAAA==" });
    expect(world.announced).toEqual([]);
  });
});
