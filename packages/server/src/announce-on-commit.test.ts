import type { LinkKind } from "@copypaste/core/access";
import type * as DbModule from "@copypaste/db/queries";
import type { ClipLinkRow } from "@copypaste/db/rows";
import { CLIP_CREATED_AT_HEADER, IDEMPOTENCY_KEY_HEADER } from "@copypaste/protocol/api";
import { LINK_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  fileRow,
  IN_SLOTS,
  keyed,
  pendingFileRow,
  proofHeaders,
} from "./test/clip-fixtures.ts";
import { queueAsRegistered, resetWorld, world } from "./test/clip-route-world.ts";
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

// A clip's read links name its channels (`clipTopics`): a write not conditional on the clip's
// version announces, after it commits, on the channels its devices are on, which its SQL function
// reads under the clip's lock (`announce_on`), never on the clip as the route read it before, whose
// read link may have been turned off since. Its holder then hears nothing of the write.

const deps = testDeps();
const { removeClip, removeFile, confirmFileUpload, addClipLink, removeClipLink, addKeySlot } =
  createApiRoutes(deps);

const READ_LINK = "66666666-6666-4666-8666-000000000001";
const WRITE_LINK = "66666666-6666-4666-8666-000000000002";
const FILE = fileRow();
const SHOWN = { [CLIP_CREATED_AT_HEADER]: clipRow().created_at };

const linkRow = (link_id: string, kind: LinkKind): ClipLinkRow => ({
  link_id,
  kind,
  secret: "AbC_-9xyzXYZ0123456789",
  key_id: null,
});

/** The clip's channel, as the doubles name it, holding no read link. */
const WITHOUT_READ_LINKS = {
  slug: "my-clip",
  clip: { id: clipRow().id, burn: false, encrypted: false },
};

beforeEach(() => {
  resetWorld();
  world.owner = true;
});

describe("a write's announcement", () => {
  it.each<[string, () => Promise<Response>]>([
    [
      "a delete",
      () => callRoute(removeClip, { slug: "my-clip" }, { method: "DELETE", headers: keyed(SHOWN) }),
    ],
    [
      "a file removed",
      () =>
        callRoute(
          removeFile,
          { slug: "my-clip", fileId: FILE.id },
          { method: "DELETE", headers: SHOWN },
        ),
    ],
    [
      "a link given",
      () =>
        callRoute(
          addClipLink,
          { slug: "my-clip" },
          {
            body: {
              linkId: "55555555-5555-4555-8555-000000000000",
              kind: "read",
              token: "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8",
              secret: "AbC_-9xyzXYZ0123456789",
              readSlot: null,
              entryKeyMac: null,
              replaces: null,
            },
            headers: { ...SHOWN, [IDEMPOTENCY_KEY_HEADER]: "77777777-7777-4777-8777-777777777777" },
          },
        ),
    ],
    [
      "another link turned off",
      () =>
        callRoute(
          removeClipLink,
          { slug: "my-clip", linkId: WRITE_LINK },
          { method: "DELETE", headers: SHOWN },
        ),
    ],
  ])("goes out for %s on the channels the clip moved to meanwhile", async (_, send) => {
    world.current = clipRow({
      clip_files: [FILE],
      clip_links: [linkRow(READ_LINK, "read"), linkRow(WRITE_LINK, "write")],
    });
    // The read link turned off between the route's read and the write.
    world.beforeWrite = () => {
      const row = world.current;
      if (!row) throw new Error("No clip");
      const kept = row.clip_links.filter((l) => l.link_id !== READ_LINK);
      world.current = { ...row, clip_links: kept, version: row.version + 1 };
    };
    expect((await send()).ok).toBe(true);
    expect(world.announcedTo).toEqual([WITHOUT_READ_LINKS]);
  });

  it("goes out for a file confirmed on the channels the clip moved to meanwhile", async () => {
    const pending = pendingFileRow();
    world.current = clipRow({ clip_files: [pending], clip_links: [linkRow(READ_LINK, "read")] });
    queueAsRegistered(pending);
    world.storedSize = 5;
    // Turned off before the copy's start, which the confirmation commits after.
    world.beforeWrite = () => {
      const row = world.current;
      if (!row) throw new Error("No clip");
      world.current = { ...row, clip_links: [], version: row.version + 1 };
    };
    const route = { slug: "my-clip", fileId: pending.id };
    expect((await callRoute(confirmFileUpload, route, { headers: SHOWN })).ok).toBe(true);
    expect(world.announcedTo).toEqual([WITHOUT_READ_LINKS]);
  });

  // A slot moves neither the version a load is checked at nor the channels: it goes out on those
  // of the clip it committed to.
  it("goes out for a slot added on the channels the clip moved to meanwhile", async () => {
    world.current = clipRow({ ...IN_SLOTS, clip_links: [linkRow(READ_LINK, "read")] });
    world.beforeWrite = () => {
      const row = world.current;
      if (!row) throw new Error("No clip");
      world.current = { ...row, clip_links: [], version: row.version + 1 };
    };
    const slot = { ...LINK_SLOT, slotId: "88888888-8888-4888-8888-888888888888" };
    const headers = {
      ...SHOWN,
      [IDEMPOTENCY_KEY_HEADER]: "77777777-7777-4777-8777-777777777777",
      ...proofHeaders(true),
    };
    const body = { expectKeyId: SAVE_CASE.keyId, slot };
    expect((await callRoute(addKeySlot, { slug: "my-clip" }, { body, headers })).ok).toBe(true);
    expect(world.announcedTo).toEqual([
      { slug: "my-clip", clip: { id: clipRow().id, burn: false, encrypted: true } },
    ]);
  });
});
