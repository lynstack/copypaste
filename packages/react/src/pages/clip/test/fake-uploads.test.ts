import { NO_FILES } from "@copypaste/core/limits";
import {
  keyIdOf,
  SAVE_CASE,
  UPLOAD_CASES,
  UPLOAD_LIMITS,
  type UploadCaseClip,
} from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it } from "vitest";
import * as SharedApi from "#/shared/api";
import { caseClipKey, holdCaseProof } from "./case-keys";
import { fakeApi } from "./fake-api";
import { clipFixture, resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

/** The clip a case finds under the name, as the fake server holds it. */
function clipOf(clip: UploadCaseClip) {
  return clipFixture({
    createdAt: SAVE_CASE.createdAt,
    isOwner: clip.owner,
    burnAfterRead: clip.burnAfterRead ?? false,
    ...caseClipKey(clip),
    files: Array.from({ length: clip.files }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      name: "a.txt",
      mime: "text/plain",
      size: 1,
      createdAt: SAVE_CASE.createdAt,
      expiresAt: "2099-01-01T00:00:00.000Z",
      wrappedKey: null,
    })),
  });
}

describe("the fake server by the upload cases", () => {
  it.each(UPLOAD_CASES)(
    "answers $when: $outcome",
    async ({ clip, key, names, noFileStore, addressSpent, outcome, wrappedKey }) => {
      world.clip = clip && clipOf(clip);
      if (noFileStore) world.siteLimits = { ...world.siteLimits, maxFiles: NO_FILES };
      holdCaseProof(clip);
      world.filesCap = UPLOAD_LIMITS.files;
      world.siteStorageFull = clip?.storageFull ?? false;
      world.addressSpent = addressSpent ?? false;
      world.storageAnswers = true;
      const { api } = fakeApi(SharedApi);
      const createdAt = names === "replaced" ? SAVE_CASE.otherCreatedAt : SAVE_CASE.createdAt;
      const meta = {
        name: "a.txt",
        mime: "text/plain",
        keyId: keyIdOf({ key }, clip ?? {}),
        wrappedKey: wrappedKey ? SAVE_CASE.wrappedKey : null,
      };
      const answered = await api
        .uploadFile({ slug: "my-clip", createdAt }, meta, new Blob(["x"]))
        .then(
          () => "registered",
          (err: unknown) => (err instanceof SharedApi.ApiError ? err.code : err),
        );
      expect(answered).toBe(outcome);
    },
  );
});
