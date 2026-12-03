import { CLIP_KEY_PROOF_HEADER } from "@copypaste/protocol/api";
import {
  GET_CASE_REQUESTERS,
  GET_CASES,
  type GetCaseClip,
  SAVE_CASE,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { hashSecret } from "./hashed-secret.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { callRoute, clipRow, IN_SLOTS } from "./test/clip-fixtures.ts";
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

const { getClip } = createApiRoutes(testDeps());

const ROWS: Record<GetCaseClip, Parameters<typeof clipRow>[0]> = {
  plain: {},
  burning: { burn_after_read: true },
  encrypted: IN_SLOTS,
  "encrypted, burning": { ...IN_SLOTS, burn_after_read: true },
};

const PROOFS = {
  "the key's": SAVE_CASE.keyProof,
  "another key's": SAVE_CASE.otherKeyProof,
  none: null,
} as const;

/** The form of a GET's response, as the cases name it. */
const formOf = (clip: Record<string, unknown>) =>
  "locked" in clip ? "locked" : "sealed" in clip ? "sealed" : "whole";

beforeEach(resetWorld);

describe("GET /api/clip by the get cases", () => {
  it.each(GET_CASES)("answers $requester of a clip $clip: $answer", async (c) => {
    const { owner, proof } = GET_CASE_REQUESTERS[c.requester];
    world.current = clipRow(ROWS[c.clip]);
    world.owner = owner;
    const sent = PROOFS[proof];
    const headers: Record<string, string> = sent === null ? {} : { [CLIP_KEY_PROOF_HEADER]: sent };
    const res = await callRoute(getClip, { slug: "my-clip" }, { method: "GET", headers });
    expect(res.status).toBe(200);
    const { clip } = (await res.json()) as { clip: Record<string, unknown> };
    expect(formOf(clip)).toBe(c.answer);
    expect(clip).not.toHaveProperty(c.answer === "whole" ? "sealed" : "content");
    // Renewed in the database for the proofs sent alone, as `find_and_renew_clip` weighs them.
    expect(world.renewedFor).toEqual([sent === null ? [] : [hashSecret(sent)]]);
  });
});
