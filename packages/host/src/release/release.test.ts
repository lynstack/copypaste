import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { RELEASE, RELEASE_TAG } from ".";

const published = JSON.parse(repoFile("packages/copypaste/package.json")) as { version: string };

describe("the release", () => {
  it("is the version the published package carries, and the tag that published it", () => {
    expect(RELEASE).toBe(published.version);
    // As the release workflow and its notes read a tag: `v` and the version.
    expect(RELEASE_TAG).toBe(`v${published.version}`);
  });
});
