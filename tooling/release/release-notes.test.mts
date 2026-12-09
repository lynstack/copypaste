import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { repoFile, ROOT } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import {
  changesIn,
  RELEASED_PACKAGES,
  releasedVersion,
  releaseNotes,
  type ReleasedPackage,
} from "./release-notes.mts";

const manifest = (folder: string) =>
  JSON.parse(repoFile(`packages/${folder}/package.json`)) as { name: string; private?: boolean };

/** A changelog as Changesets writes one, with a change whose own text holds a heading. */
const CHANGELOG = `# @lynstack/copypaste

## 0.10.0

### Minor Changes

- 1a2b3c4: Files go up in chunks.

  ## Update your host

  Run \`pnpm db:migrate\`.

## 0.2.0

## 0.1.0

### Minor Changes

- 5d6e7f8: First release.
`;

const released = (fields: Partial<ReleasedPackage> = {}): ReleasedPackage => ({
  name: "@lynstack/copypaste",
  version: "0.10.0",
  changelog: CHANGELOG,
  ...fields,
});

describe("RELEASED_PACKAGES", () => {
  it("are the packages of packages/ that aren't private", () => {
    const root = path.join(ROOT, "packages");
    // A folder with no manifest is no package: an install may leave a node_modules there.
    const folders = readdirSync(root).filter((folder) =>
      existsSync(path.join(root, folder, "package.json")),
    );
    const published = folders.filter((folder) => manifest(folder).private !== true);
    expect([...RELEASED_PACKAGES].sort()).toEqual(published.sort());
  });

  it("share one version, as Changesets' fixed group", () => {
    const { fixed } = JSON.parse(repoFile(".changeset/config.json")) as { fixed: string[][] };
    expect(fixed).toEqual([RELEASED_PACKAGES.map((folder) => manifest(folder).name)]);
  });

  it("end with the generator, whose hosts install the others' version", () => {
    expect(RELEASED_PACKAGES.at(-1)).toBe("create-copypaste");
  });
});

describe("releasedVersion", () => {
  it("is the version the tag names, when every package is at it", () => {
    expect(releasedVersion("v0.10.0", [released(), released()])).toBe("0.10.0");
    expect(releasedVersion("v10.0.12", [released({ version: "10.0.12" })])).toBe("10.0.12");
  });

  it.each(["0.10.0", "v0.10", "v0.10.0-next.1", "vv0.10.0"])("refuses the tag %s", (tag) => {
    expect(() => releasedVersion(tag, [])).toThrow(`${tag} is not a release's tag, such as v0.2.0`);
  });

  it("names each package at another version, and it", () => {
    const packages = [
      released(),
      released({ name: "a", version: "0.2.0" }),
      released({ name: "b", version: "0.1.0" }),
    ];
    expect(() => releasedVersion("v0.10.0", packages)).toThrow(
      "v0.10.0 is on a commit that holds a at 0.2.0, b at 0.1.0",
    );
  });
});

describe("changesIn", () => {
  it.each([
    [
      "0.10.0",
      "### Minor Changes\n\n- 1a2b3c4: Files go up in chunks.\n\n  ## Update your host\n\n  Run `pnpm db:migrate`.",
    ],
    ["0.2.0", ""],
    ["0.1.0", "### Minor Changes\n\n- 5d6e7f8: First release."],
    ["0.1", null],
  ])("takes what is under %s alone", (version, changes) => {
    expect(changesIn(CHANGELOG, version)).toBe(changes);
  });
});

describe("releaseNotes", () => {
  it("puts each package that changed under its name, in order, the others left out", () => {
    const packages = [
      released({ name: "a", changelog: "# a\n\n## 0.10.0\n\n- one\n" }),
      released({ name: "b", changelog: "# b\n\n## 0.10.0\n\n## 0.2.0\n\n- old\n" }),
      released({ name: "c", changelog: "# c\n\n## 0.10.0\n\n- two\n" }),
    ];
    expect(releaseNotes("0.10.0", packages)).toBe("## a\n\n- one\n\n## c\n\n- two\n");
  });

  it("refuses a package whose changelog lacks the version", () => {
    expect(() => releaseNotes("0.3.0", [released()])).toThrow(
      "@lynstack/copypaste's CHANGELOG.md has no 0.3.0",
    );
  });

  it("refuses a version no changelog says anything of", () => {
    expect(() => releaseNotes("0.2.0", [released()])).toThrow(
      "No CHANGELOG.md says what 0.2.0 changes",
    );
  });
});
