import { uploadPathOf } from "@copypaste/core/files";
import {
  UPLOAD_CONFIRM_SECONDS,
  UPLOAD_LANDS_WITHIN_SECONDS,
  UPLOAD_URL_TTL_SECONDS,
} from "@copypaste/core/limits";
import { REFUSALS } from "@copypaste/core/refusals";
import type * as DbModule from "@copypaste/db/queries";
import type { WholeClip } from "@copypaste/db/rows";
import { CLIP_CREATED_AT_HEADER } from "@copypaste/protocol/api";
import { keyIdOf, SAVE_CASE, UPLOAD_CASES, type UploadCaseClip } from "@copypaste/protocol/cases";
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
  proofHeaders,
  SENT_KEY,
} from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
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
const { startFileUpload } = createApiRoutes(deps);

const NOW = Date.parse("2026-06-01T00:00:00.000Z");
const FILE = { name: "a.txt", mime: "text/plain", size: 1 };

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ now: NOW });
});

/** The clip row a case finds under the name. */
function rowOf(clip: UploadCaseClip) {
  return clipRow({
    created_at: SAVE_CASE.createdAt,
    burn_after_read: clip.burnAfterRead ?? false,
    ...(clip.encrypted ? IN_SLOTS : {}),
    clip_files: Array.from({ length: clip.files }, () => fileRow()),
  });
}

/**
 * Asserts the file registered pending on the clip found, its key wrapped under the clip's when
 * sent so, its object queued, and its link.
 */
function expectRegistered(
  found: WholeClip,
  keyId: string | null,
  wrappedKey: string | null,
  answer: unknown,
) {
  const { fileId } = answer as { fileId: string };
  const storagePath = `${found.id}/${fileId}`;
  expect(answer).toEqual({
    fileId: expect.any(String),
    uploadUrl: "https://store.test/upload",
    uploadHeaders: { "x-store-header": "yes" },
  });
  expect(world.authorized).toEqual([
    { write: "registerFile", burn: found.burn_after_read, key: SENT_KEY, keyId },
  ]);
  const pending = fileRow({
    id: fileId,
    clip_id: found.id,
    storage_path: storagePath,
    ...FILE,
    uploaded: false,
    created_at: new Date(NOW).toISOString(),
    confirm_by: new Date(NOW + UPLOAD_CONFIRM_SECONDS * 1000).toISOString(),
    key_id: wrappedKey === null ? null : keyId,
    wrapped_key: wrappedKey,
  });
  // Pending, so no load shows it: the version stays, and no device hears of it.
  expect(world.current).toEqual({ ...found, clip_files: [...found.clip_files, pending] });
  expect(world.announced).toEqual([]);
  // The upload's own object, which its link writes, goes once an upload begun by that deadline
  // can no longer complete, whatever happens; the file's key names no object until a confirmation
  // copies one there.
  const due = new Date(NOW + (UPLOAD_CONFIRM_SECONDS + UPLOAD_LANDS_WITHIN_SECONDS) * 1000);
  expect(world.queuedObjects).toEqual(new Map([[uploadPathOf(storagePath), due]]));
  expect(world.uploadLinks).toEqual([
    { key: uploadPathOf(storagePath), size: FILE.size, seconds: UPLOAD_URL_TTL_SECONDS },
  ]);
}

describe("POST /api/clip/files by the upload cases", () => {
  const cases = UPLOAD_CASES.filter((c) => c.checkedBy === "route");

  it.each(cases)(
    "answers $when: $outcome",
    async ({ clip, key, wrappedKey: wraps, names, noFileStore, outcome }) => {
      const found = clip && rowOf(clip);
      world.current = found;
      world.hasFileStore = !noFileStore;
      world.owner = clip?.owner ?? false;
      const createdAt = names === "replaced" ? SAVE_CASE.otherCreatedAt : SAVE_CASE.createdAt;
      const keyId = keyIdOf({ key }, clip ?? {});
      const wrappedKey = wraps ? SAVE_CASE.wrappedKey : null;
      const res = await callRoute(
        startFileUpload,
        { slug: "my-clip" },
        {
          body: { ...FILE, keyId, wrappedKey },
          headers: keyed({ [CLIP_CREATED_AT_HEADER]: createdAt, ...proofHeaders(clip?.provesKey) }),
        },
      );
      const answer = (await res.json()) as { code?: string };
      expect(res.ok ? "registered" : answer.code).toBe(outcome);
      expect(res.status).toBe(outcome === "registered" ? 201 : REFUSALS[outcome].status);
      if (found && outcome === "registered") {
        return expectRegistered(found, keyId, wrappedKey, answer);
      }
      // Refused before any write: nothing registered, queued or handed out.
      expect(world.authorized).toEqual([]);
      expect(world.current).toEqual(found);
      expect(world.queuedObjects.size).toBe(0);
      expect(world.uploadLinks).toEqual([]);
      expect(world.announced).toEqual([]);
    },
  );
});
