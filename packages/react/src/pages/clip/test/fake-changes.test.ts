import {
  CHANGE_CASE,
  CHANGE_CASES,
  type ChangeCase,
  type ChangeCaseClip,
  type ChangeCaseOutcome,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { caseClipKey, holdCaseProof } from "./case-keys";
import { fakeApi } from "./fake-api";
import { clipFixture, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

const named = { idempotencyKey: "case-key" as SharedApi.IdempotencyKey };

/** The clip a case finds under the name, as the fake server holds it. */
function clipOf(clip: ChangeCaseClip) {
  return clipFixture({
    createdAt: CHANGE_CASE.createdAt,
    isOwner: clip.owner,
    burnAfterRead: clip.burnAfterRead ?? false,
    expiresAt: clip.keptWhileUsed ? null : "2099-01-01T00:00:00.000Z",
    expiryVersion: clip.expiryVersion ?? 0,
    ...caseClipKey(clip, clip.keyId),
    files: Array.from({ length: clip.files ?? 0 }, () => ({
      id: CHANGE_CASE.fileId,
      name: "a.txt",
      mime: "text/plain",
      size: 1,
      createdAt: CHANGE_CASE.createdAt,
      expiresAt: "2099-01-01T00:00:00.000Z",
      wrappedKey: null,
    })),
  });
}

/** Sends the case's change to the fake server, naming the clip it names. */
async function send({ change, names }: ChangeCase): Promise<unknown> {
  const { api } = fakeApi(SharedApi);
  const createdAt = names === "replaced" ? CHANGE_CASE.otherCreatedAt : CHANGE_CASE.createdAt;
  const ref = { slug: "my-clip", createdAt };
  switch (change.kind) {
    case "extend": {
      const extending = api.extend(ref, change.minutes, change.baseExpiryVersion, named);
      // The fake holds an expiry change until the test responds to it: at once here.
      await Promise.resolve();
      world.expiryRequests.at(-1)?.answer("2099-01-01T01:00:00.000Z");
      return extending;
    }
    case "setLifetime":
      return api.setLifetime(ref, change.ttlMinutes, change.baseExpiryVersion, named);
    case "delete":
      return api.remove(ref, named);
    case "reveal":
      return api.reveal(ref, { expectKeyId: change.expectKeyId }, named);
    case "removeFile":
      return api.removeFile(ref, change.fileId);
  }
}

/**
 * The fake server's response, as the cases name it; for a refusal without a code, which the
 * page has no message for, `uncoded` and its status, no case's outcome.
 */
async function outcomeOf(
  sending: Promise<unknown>,
): Promise<ChangeCaseOutcome | `uncoded ${number}`> {
  try {
    const answer = (await sending) as { burned?: boolean };
    return answer.burned ? "burned" : "done";
  } catch (err) {
    if (!(err instanceof SharedApi.ApiError)) throw err;
    return err.code ?? `uncoded ${err.status}`;
  }
}

describe("the fake server by the change cases", () => {
  it.each(CHANGE_CASES)("answers $when: $outcome", async (c) => {
    world.clip = c.clip && clipOf(c.clip);
    holdCaseProof(c.clip, c.clip?.keyId);
    expect(await outcomeOf(send(c))).toBe(c.outcome);
  });
});

describe("the fake server, sent a keyed write without its Idempotency-Key", () => {
  // The page's API always names one; as the server refuses a write that doesn't.
  const unnamed = {} as { idempotencyKey: SharedApi.IdempotencyKey };

  it.each([
    ["a delete", "delete" as const],
    ["a reveal", "reveal" as const],
  ])("refuses %s with 400, changing nothing", async (_, kind) => {
    const clip = clipFixture({ createdAt: CHANGE_CASE.createdAt, burnAfterRead: true });
    world.clip = clip;
    const { api } = fakeApi(SharedApi);
    const ref = { slug: "my-clip", createdAt: CHANGE_CASE.createdAt };
    const sending =
      kind === "delete"
        ? api.remove(ref, unnamed)
        : api.reveal(ref, { expectKeyId: null }, unnamed);
    expect(await outcomeOf(sending)).toBe("uncoded 400");
    expect(world.clip).toEqual(clip);
    expect(world.carriedOut.size).toBe(0);
  });
});
