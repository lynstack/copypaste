import {
  CATCH_UP_CASES,
  type CatchUpCaseClip,
  SAVE_CASE,
  SAVE_CASES,
  type SaveCaseClip,
  type SaveCaseOutcome,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { caseClipKey, holdCaseProof } from "./case-keys";
import { fakeSaves } from "./fake-saves";
import { appendedElsewhere, savedElsewhere } from "./fake-server-text";
import { clipFixture, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

/** The clip a case finds under the name, as the fake server holds it. */
function clipOf(clip: SaveCaseClip) {
  return clipFixture({
    version: clip.version,
    createdAt: SAVE_CASE.createdAt,
    isOwner: clip.owner,
    burnAfterRead: clip.burnAfterRead ?? false,
    burnVersion: clip.burnVersion ?? 0,
    ...caseClipKey(clip),
    files: Array.from({ length: clip.files ?? 0 }, (_, i) => ({
      id: `00000000-0000-4000-9000-${String(i).padStart(12, "0")}`,
      name: "a.txt",
      mime: "text/plain",
      size: 1,
      createdAt: SAVE_CASE.createdAt,
      expiresAt: "2099-01-01T00:00:00.000Z",
      wrappedKey: null,
    })),
  });
}

/** The fake server's response, as the cases name it. */
async function outcomeOf(saving: Promise<unknown>): Promise<SaveCaseOutcome> {
  try {
    await saving;
    return "saved";
  } catch (err) {
    if (!(err instanceof SharedApi.ApiError)) throw err;
    if (err.code) return err.code;
    expect(err.status).toBe(400);
    return "invalid";
  }
}

describe("the fake server by the save cases", () => {
  it.each(SAVE_CASES)("answers $when: $outcome", async ({ clip, body, site, outcome }) => {
    world.clip = clip && clipOf(clip);
    world.siteDatabaseFull = site?.databaseFull ?? false;
    world.addressSpent = site?.addressSpent ?? false;
    world.addressRewroteItsDay = site?.addressRewroteItsDay ?? false;
    holdCaseProof(clip);
    const { saveText, append } = fakeSaves(SharedApi);
    // As the client sends each: an update through `append`, any other save as it is.
    const sending =
      body.update === undefined
        ? saveText("my-clip", body)
        : append("my-clip", { ...body, update: body.update });
    expect(await outcomeOf(sending)).toBe(outcome);
  });
});

describe("the fake server by the catch-up cases", () => {
  /** The clip a case finds, by the creator: saved whole at version 2, then appended to. */
  function holdCaughtUp({ stored, appendsSince }: CatchUpCaseClip) {
    world.clip = clipFixture({ version: 1, createdAt: SAVE_CASE.createdAt, isOwner: true });
    world.clip =
      stored === "with state"
        ? savedElsewhere("saved whole")
        : { ...world.clip, content: "saved whole", state: null, version: 2 };
    for (let i = 0; i < appendsSince; i++) appendedElsewhere(`appended ${i}`);
    return world.clip.version;
  }

  it.each(CATCH_UP_CASES)("answers $when", async ({ clip, body, outcome }) => {
    const baseVersion = holdCaughtUp(clip) - 1;
    const { saveText } = fakeSaves(SharedApi);
    const refusal = await saveText("my-clip", { ...body, baseVersion }).catch(
      (err: unknown) => err,
    );
    if (!(refusal instanceof SharedApi.ApiError)) throw new Error("The save was taken");
    expect(refusal.code).toBe("stale");
    const { catchUp } = refusal;
    expect(catchUp ? { updates: catchUp.updates.length } : null).toEqual(outcome);
  });
});
