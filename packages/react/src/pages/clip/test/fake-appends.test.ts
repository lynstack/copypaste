import {
  APPEND_CASES,
  APPEND_LIMITS,
  type AppendCaseClip,
  type AppendCaseOutcome,
  loggedUpdate,
  keyIdOf,
  seqOf,
  updateOf,
  SAVE_CASE,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { caseClipKey, holdCaseProof } from "./case-keys";
import { fakeSaves } from "./fake-saves";
import { clipFixture, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

/** Puts the clip a case finds in the fake server, its log and fold as the case names them. */
function holdClip(clip: AppendCaseClip) {
  world.clip = clipFixture({
    version: clip.version,
    createdAt: SAVE_CASE.createdAt,
    ...caseClipKey(clip.encrypted ? { encrypted: true } : null),
    updates: clip.log.map(loggedUpdate),
  });
  world.log = clip.log.map((seq) => ({ seq, update: loggedUpdate(seq) }));
  world.snapshotVersion = clip.foldedAt;
  const { content, state } = world.clip;
  world.stateWrite = { version: clip.foldedAt, content, state };
  world.logCap = APPEND_LIMITS.updates;
  world.logBytesCap = APPEND_LIMITS.bytes;
  // An encrypted clip's appends come from one proving its key, as only one who holds it seals.
  holdCaseProof({ provesKey: true });
}

/** The fake server's response, as the cases name it. */
async function outcomeOf(
  appending: Promise<{ missed: readonly string[] }>,
): Promise<AppendCaseOutcome> {
  try {
    return { missed: (await appending).missed.map(seqOf) };
  } catch (err) {
    if (!(err instanceof SharedApi.ApiError)) throw err;
    const { code } = err;
    if (code === "stale" || code === "encryption" || code === "logFull") return code;
    throw err;
  }
}

describe("the fake server by the append cases", () => {
  it.each(APPEND_CASES)("answers $when", async ({ clip, append, outcome }) => {
    holdClip(clip);
    const { append: send } = fakeSaves(SharedApi);
    const sent = send("my-clip", {
      update: updateOf(append.bytes),
      baseVersion: append.after,
      baseCreatedAt: SAVE_CASE.createdAt,
      expectKeyId: keyIdOf(append, clip),
      mustExist: true,
    });
    expect(await outcomeOf(sent)).toEqual(outcome);
  });
});
