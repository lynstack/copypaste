import type * as DbModule from "@copypaste/db/queries";
import type { WholeClip } from "@copypaste/db/rows";
import { CLIP_CREATED_AT_HEADER } from "@copypaste/protocol/api";
import {
  CHANGE_CASE,
  CHANGE_CASES,
  TEST_SITE_LIMITS,
  type ChangeCase,
  type ChangeCaseClip,
  type ChangeCaseOutcome,
} from "@copypaste/protocol/cases";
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
const { changeClipExpiry, removeClip, revealClip, removeFile } = createApiRoutes(deps);

beforeEach(resetWorld);

/** The clip row a case finds under the name. */
function rowOf(clip: ChangeCaseClip) {
  return clipRow({
    created_at: CHANGE_CASE.createdAt,
    burn_after_read: clip.burnAfterRead ?? false,
    kept_while_used: clip.keptWhileUsed ?? false,
    expiry_version: clip.expiryVersion ?? 0,
    clip_files: Array.from({ length: clip.files ?? 0 }, () => fileRow({ id: CHANGE_CASE.fileId })),
    ...(clip.keyId === undefined ? {} : { ...IN_SLOTS, key_id: clip.keyId }),
  });
}

/** Sends the case's change to its route, naming the clip it names. */
function send({ clip, change, names }: ChangeCase): Promise<Response> {
  const slug = "my-clip";
  const createdAt = names === "replaced" ? CHANGE_CASE.otherCreatedAt : CHANGE_CASE.createdAt;
  const headers = { [CLIP_CREATED_AT_HEADER]: createdAt, ...proofHeaders(clip?.provesKey) };
  switch (change.kind) {
    case "extend":
    case "setLifetime": {
      const { kind: _kind, ...body } = change;
      return callRoute(changeClipExpiry, { slug }, { body, headers: keyed(headers) });
    }
    case "delete":
      return callRoute(removeClip, { slug }, { method: "DELETE", headers: keyed(headers) });
    case "reveal":
      return callRoute(
        revealClip,
        { slug },
        { body: { expectKeyId: change.expectKeyId }, headers: keyed(headers) },
      );
    case "removeFile":
      return callRoute(removeFile, { slug, fileId: change.fileId }, { method: "DELETE", headers });
  }
}

/** What the route responded with, as the cases name it; undefined for a refusal with no code. */
async function outcomeOf(res: Response): Promise<ChangeCaseOutcome | undefined> {
  const answer = (await res.json()) as { burned?: boolean; code?: ChangeCaseOutcome };
  if (res.ok) return answer.burned ? "burned" : "done";
  return answer.code;
}

/** Asserts what a change carried out wrote, deleted and announced, on the clip it found. */
function expectDone({ change }: ChangeCase, found: WholeClip) {
  const subject = { id: found.id, burn: found.burn_after_read, encrypted: found.encrypted };
  const announcedOn = [{ slug: "my-clip", clip: subject }];
  const changed = { event: "changed", payload: {} };
  switch (change.kind) {
    case "extend":
    case "setLifetime": {
      const kept = change.kind === "setLifetime" && change.ttlMinutes === null;
      expect(world.updates).toEqual([
        {
          expires_at: kept ? null : expect.any(String),
          // Kept so for the site's days, which the clip keeps while it is.
          ...(kept ? { kept_days: TEST_SITE_LIMITS.keptWhileUsedDays } : {}),
          expiry_version: found.expiry_version + 1,
          version: found.version + 1,
        },
      ]);
      expect(world.current).toMatchObject({ version: found.version + 1 });
      expect(world.announced).toEqual([changed]);
      expect(world.announcedTo).toEqual(announcedOn);
      return;
    }
    case "delete":
      expect(world.authorized).toEqual([
        { write: "delete", burn: found.burn_after_read, key: SENT_KEY },
      ]);
      expect(world.current).toBeNull();
      expect(world.announced).toEqual([{ event: "deleted", payload: {} }]);
      expect(world.announcedTo).toEqual(announcedOn);
      return;
    case "reveal":
      // Read as it is, burning nothing.
      expect(world.burns).toEqual([]);
      expect(world.current).toEqual(found);
      expect(world.announced).toEqual([]);
      return;
    case "removeFile":
      expect(world.authorized).toEqual([{ write: "removeFile", burn: found.burn_after_read }]);
      expect(world.current?.clip_files).toEqual([]);
      expect(world.announced).toEqual([changed]);
      expect(world.announcedTo).toEqual(announcedOn);
  }
}

/** Asserts the reveal burned the clip, telling its creator's tabs it was opened. */
function expectBurned(found: WholeClip) {
  expect(world.burns).toEqual([
    { clipId: found.id, expectKeyId: found.key_id, deleteAfter: expect.any(Date), key: SENT_KEY },
  ]);
  expect(world.current).toBeNull();
  expect(world.announced).toEqual([{ event: "deleted", payload: { revealed: true } }]);
  const subject = { id: found.id, burn: true, encrypted: found.encrypted };
  expect(world.announcedTo).toEqual([{ slug: "my-clip", clip: subject }]);
}

describe("the clip routes by the change cases", () => {
  it.each(CHANGE_CASES)("answer $when: $outcome", async (c) => {
    const found = c.clip && rowOf(c.clip);
    world.current = found;
    world.owner = c.clip?.owner ?? false;
    expect(await outcomeOf(await send(c))).toBe(c.outcome);
    if (found && c.outcome === "done") return expectDone(c, found);
    if (found && c.outcome === "burned") return expectBurned(found);
    // Refused before any write, or by the burn's own condition (`burn_on_reveal`, under the row
    // lock, on the key the reader was shown): the clip is as it was, and no device hears of it.
    expect(world.updates).toEqual([]);
    expect(world.authorized).toEqual([]);
    const { change } = c;
    const burnRefused = found && change.kind === "reveal" && c.outcome === "encryption";
    expect(world.burns).toEqual(
      burnRefused
        ? [
            {
              clipId: found.id,
              expectKeyId: change.expectKeyId,
              deleteAfter: expect.any(Date),
              key: SENT_KEY,
            },
          ]
        : [],
    );
    expect(world.current).toEqual(found);
    expect(world.announced).toEqual([]);
  });
});
