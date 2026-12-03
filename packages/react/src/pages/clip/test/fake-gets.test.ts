import { GET_CASE_REQUESTERS, GET_CASES, SAVE_CASE } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { caseClipKey } from "./case-keys";
import { fakeApi } from "./fake-api";
import { clipFixture, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

/** The form of a GET's response, as the cases name it. */
const formOf = (clip: SharedApi.ClipGetResponse["clip"]) =>
  "locked" in clip ? "locked" : "sealed" in clip ? "sealed" : "whole";

describe("the fake server by the get cases", () => {
  it.each(GET_CASES)("answers $requester of a clip $clip: $answer", async (c) => {
    const { owner, proof } = GET_CASE_REQUESTERS[c.requester];
    world.clip = clipFixture({
      isOwner: owner,
      burnAfterRead: c.clip.endsWith("burning"),
      ...caseClipKey({ encrypted: c.clip.startsWith("encrypted") }),
    });
    world.proofs.set(SAVE_CASE.keyId, SAVE_CASE.keyProof);
    const sent = { "the key's": SAVE_CASE.keyProof, "another key's": SAVE_CASE.otherKeyProof };
    world.tabProof = proof === "none" ? null : sent[proof];
    const { clip } = await fakeApi(SharedApi).api.get("my-clip");
    expect(formOf(clip)).toBe(c.answer);
  });
});
