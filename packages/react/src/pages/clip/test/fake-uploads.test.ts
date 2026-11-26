import {
  saltOf,
  SAVE_CASE,
  UPLOAD_CASES,
  UPLOAD_LIMITS,
  type UploadCaseClip,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { fakeApi } from "./fake-api";
import { clipFixture, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

/** The clip a case finds under the name, as the fake server holds it. */
function clipOf(clip: UploadCaseClip) {
  return clipFixture({
    createdAt: SAVE_CASE.createdAt,
    isOwner: clip.owner,
    burnAfterRead: clip.burnAfterRead ?? false,
    encrypted: clip.encrypted ?? false,
    salt: clip.encrypted ? SAVE_CASE.salt : null,
    files: Array.from({ length: clip.files }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      name: "a.txt",
      mime: "text/plain",
      size: 1,
      createdAt: SAVE_CASE.createdAt,
      expiresAt: "2099-01-01T00:00:00.000Z",
    })),
  });
}

describe("the fake server by the upload cases", () => {
  it.each(UPLOAD_CASES)("answers $when: $outcome", async ({ clip, key, names, outcome }) => {
    world.clip = clip && clipOf(clip);
    world.filesCap = UPLOAD_LIMITS.files;
    world.siteStorageFull = clip?.siteFull ?? false;
    world.storageAnswers = true;
    const { api } = fakeApi(SharedApi);
    const createdAt = names === "replaced" ? SAVE_CASE.otherCreatedAt : SAVE_CASE.createdAt;
    const meta = { name: "a.txt", mime: "text/plain", salt: saltOf({ key }, clip ?? {}) };
    const answered = await api
      .uploadFile({ slug: "my-clip", createdAt }, meta, new Blob(["x"]))
      .then(
        () => "registered",
        (err: unknown) => (err instanceof SharedApi.ApiError ? err.code : err),
      );
    expect(answered).toBe(outcome);
  });
});
