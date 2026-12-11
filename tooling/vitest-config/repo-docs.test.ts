// Keeps the guides honest about the code: every repository path (from the root, from the guide's
// own folder, or a link's target), root script, commit type and scope, and package subpath a
// Markdown file names must exist, so a rename that misses a guide fails here.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoFile, ROOT } from "./repo-file.ts";

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);

/**
 * Every guide: each Markdown file git tracks, by its path from the root, but the changelogs and the
 * changesets they are written from, which keep the names a release had.
 */
const GUIDES = git("ls-files", "*.md", ":!*CHANGELOG.md", ":!.changeset");

/** The folders that hold the workspace's packages: a commit's scope names one of their children. */
const PACKAGE_FOLDERS = ["apps", "packages", "tooling"] as const;

/** A scope a commit takes that is no package: the whole of a folder of its own. */
const FOLDER_SCOPES = ["infra"];

/** pnpm's own commands and options, which a guide names beside the root scripts. */
const PNPM_OWN = ["install", "outdated", "publish", "exec", "add", "create", "dlx", "--filter"];

/** Names spelled as an import path that aren't one: the tracer names of docs/operations.md. */
const NOT_IMPORT_PATHS = new Set(["@lynstack/copypaste/server", "@lynstack/copypaste/db"]);

type Manifest = {
  name: string;
  scripts?: Record<string, string>;
  exports?: Record<string, unknown>;
  publishConfig?: { exports?: Record<string, unknown> };
};

const manifest = (file: string) => JSON.parse(repoFile(file)) as Manifest;

/**
 * Each workspace package by name, with the subpaths it exports: `null` for one with no
 * `exports`, whose every file is one.
 */
const PACKAGES = new Map(
  [
    ...PACKAGE_FOLDERS.flatMap((folder) =>
      readdirSync(path.join(ROOT, folder)).map((name) => `${folder}/${name}/package.json`),
    ),
    "infra/docker/package.json",
  ]
    .filter((file) => existsSync(path.join(ROOT, file)))
    .map((file) => {
      const { name, exports, publishConfig } = manifest(file);
      const subpaths = Object.keys({ ...exports, ...publishConfig?.exports });
      const folder = path.dirname(file);
      return [
        name,
        { folder, subpaths: exports === undefined ? null : new Set(subpaths) },
      ] as const;
    }),
);

const ROOT_SCRIPTS = Object.keys(manifest("package.json").scripts ?? {});

/** The folders at the root a path from the root starts with. */
const ROOT_FOLDERS = ["apps", "packages", "tooling", "infra", "docs", ".github"];

/** The folders inside a package a path in one starts with (`packagePathBases`). */
const PACKAGE_PARTS = ["src", "test", "tests", "integration", "migrations", "templates", "cases"];

/** The characters of a path's rest: Next.js's route groups and params among them. */
const PATH_REST = String.raw`[\w.@()/[\]-]*`;

/** A path starting with one of `folders`, not inside a longer path or a URL. */
const pathsFrom = (folders: readonly string[]) =>
  new RegExp(
    String.raw`(?<![\w./@-])((?:${folders.join("|").replaceAll(".", "\\.")})/${PATH_REST})`,
    "g",
  );

/** A Markdown link's target, its fragment left out. */
const LINK_TARGET = /\]\(([^)\s#]*)(?:#[^)\s]*)?\)/g;

/** A link to a section: its target, empty for the guide's own, and the section's fragment. */
const LINK_TO_SECTION = /\]\(([^)\s#]*#[^)\s]+)\)/g;

/** The fragment GitHub gives each heading of `guide`, which is all a link to a section names. */
const sectionsOf = (guide: string): Set<string> =>
  new Set(
    [...repoFile(guide).matchAll(/^#{1,6} (.+)$/gm)].map(([, heading = ""]) =>
      heading
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_\- ]/gu, "")
        .replaceAll(" ", "-"),
    ),
  );

/**
 * A path as prose ends it: without a link's target after its text, the punctuation after it, a
 * closing parenthesis it doesn't open, or a trailing slash.
 */
function trimmed(text: string): string {
  let name = (text.split("](")[0] ?? "").replace(/[.,:;]+$/, "");
  while (name.endsWith(")") && name.split("(").length <= name.split(")").length - 1) {
    name = name.slice(0, -1).replace(/[.,:;]+$/, "");
  }
  return name.replace(/\/$/, "");
}

/** The folder of every workspace package. */
const EACH_PACKAGE_FOLDER = [...PACKAGES.values()].map(({ folder }) => folder);

/**
 * The folders a package path `guide` names may be in: a guide inside a package names its own
 * folder's, as `test/` beside the clip page's guide is that page's; a guide outside one names
 * some package's, which its sentence says.
 */
function packagePathBases(guide: string): string[] {
  const inPackage = EACH_PACKAGE_FOLDER.some((folder) => guide.startsWith(`${folder}/`));
  return inPackage ? [path.dirname(guide)] : EACH_PACKAGE_FOLDER;
}

/** Each match of `pattern`'s first group in `guide`'s lines, with the line it is on. */
function namedIn(guide: string, pattern: RegExp): { at: string; name: string }[] {
  return repoFile(guide)
    .split("\n")
    .flatMap((line, index) =>
      [...line.matchAll(pattern)].map((match) => ({
        at: `${guide}:${index + 1}`,
        name: match[1] ?? "",
      })),
    );
}

/** A guide's text in backticks and double quotes, each with the line it is on. */
function quotedIn(guide: string): { at: string; text: string }[] {
  return repoFile(guide)
    .split("\n")
    .flatMap((line, index) =>
      [...line.matchAll(/`([^`]+)`|"([^"\n]+)"/g)].map((match) => ({
        at: `${guide}:${index + 1}`,
        text: match[1] ?? match[2] ?? "",
      })),
    );
}

const QUOTED = GUIDES.filter(isRead).flatMap(quotedIn);

/** Whether `file`, by its path from the root, exists, or git ignores it. */
const existsFromRoot = (file: string) => existsSync(path.join(ROOT, file)) || isIgnored(file);

/** The commit types CONTRIBUTING.md allows, read from its list. */
const COMMIT_TYPES = [
  ...(/The type is one\s+of ([^]*?)\.\n/.exec(repoFile("CONTRIBUTING.md"))?.[1] ?? "").matchAll(
    /`(\w+)`/g,
  ),
].map((match) => match[1] ?? "");

/** Whether git ignores `file`: one a person writes (`.env.local`) or an install makes. */
const isIgnored = (file: string) => {
  try {
    execFileSync("git", ["check-ignore", "--quiet", "--no-index", file], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
};

/** What `exists` names that the repository lacks, each with where it is named. */
const missing = (named: { at: string; name: string }[], exists: (name: string) => boolean) =>
  named.filter(({ name }) => !exists(name)).map(({ at, name }) => `${at} ${name}`);

/** The files written for coding agents: their guides, and Claude Code's skills and settings. */
const FOR_AGENTS = /(?:^|\/)(?:AGENTS|CLAUDE)\.md$|^\.claude\//;

/** The project's own skills, by the name of their folder. */
const SKILLS = git("ls-files", ".claude/skills/*/SKILL.md").map((file) =>
  path.basename(path.dirname(file)),
);

/** The files outside `FOR_AGENTS` that name one of those, and why each may. */
const MAY_NAME_A_GUIDE: Record<string, string> = {
  "CONTRIBUTING.md": "tells a contributor's coding agent where to start",
  "apps/host-next/test/generated-host.test.ts": "lists the files the generator doesn't write",
  "tooling/vitest-config/repo-docs.test.ts": "is this test",
  "turbo.json": "hashes the skills into the tests' cached results",
};

describe("the guides for coding agents", () => {
  // They link to the docs and the code, never the other way: a person reads those without them, and
  // a guide is rewritten without breaking a comment. Every file is read, not only those `repoFile`
  // allows, so this package's turbo.json turns the tests' cache off.
  it("are named by no other file", () => {
    expect(SKILLS).toContain("copypaste-testing");
    const named = String.raw`\b(AGENTS|CLAUDE)\b|\.claude/skills|\b(${SKILLS.join("|")})\b`;
    const naming = git("grep", "--untracked", "--files-with-matches", "--perl-regexp", named);
    expect(naming.filter((file) => !FOR_AGENTS.test(file)).toSorted()).toEqual(
      Object.keys(MAY_NAME_A_GUIDE).toSorted(),
    );
  });
});

describe("the Markdown guides", () => {
  it("are each among turbo.json's test inputs, so a change to one runs this test again", () => {
    expect(GUIDES.filter((guide) => !isRead(guide))).toEqual([]);
  });

  it("name only repository paths that exist, or that git ignores (a file a person writes)", () => {
    const named = GUIDES.flatMap((guide) =>
      namedIn(guide, pathsFrom(ROOT_FOLDERS)).map(({ at, name }) => ({ at, name: trimmed(name) })),
    );
    expect(named.map(({ name }) => name)).toContain("docs/interface.md");
    expect(missing(named, existsFromRoot)).toEqual([]);
  });

  it("name only package paths that exist in the package they are of", () => {
    const named = GUIDES.flatMap((guide) =>
      namedIn(guide, pathsFrom(PACKAGE_PARTS)).flatMap(({ at, name }) => {
        const rest = trimmed(name);
        // A folder alone ("`src/` of each package") names no one package's.
        return rest.includes("/") ? [{ at, name: rest, guide }] : [];
      }),
    );
    expect(named.map(({ name }) => name)).toContain("src/request-parsing.ts");
    const exists = ({ name, guide }: (typeof named)[number]) =>
      packagePathBases(guide).some((base) => existsSync(path.join(ROOT, base, name))) ||
      existsFromRoot(name);
    expect(named.filter((named) => !exists(named)).map(({ at, name }) => `${at} ${name}`)).toEqual(
      [],
    );
  });

  it("link only to files that exist, from the guide's own folder", () => {
    const named = GUIDES.flatMap((guide) =>
      namedIn(guide, LINK_TARGET)
        .filter(({ name }) => name !== "" && !/^[a-z]+:/.test(name))
        .map(({ at, name }) => ({ at, name: path.join(path.dirname(guide), name) })),
    );
    expect(named.map(({ name }) => name)).toContain("AGENTS.md");
    expect(missing(named, existsFromRoot)).toEqual([]);
  });

  it("link only to sections that exist", () => {
    const named = GUIDES.flatMap((guide) =>
      namedIn(guide, LINK_TO_SECTION)
        .filter(({ name }) => !/^[a-z]+:/.test(name))
        .map(({ at, name }) => {
          const [target = "", section = ""] = name.split("#");
          const file = target === "" ? guide : path.join(path.dirname(guide), target);
          return { at, name: `${file}#${section}` };
        }),
    ).filter(({ name }) => /\.md#/.test(name));
    expect(named.map(({ name }) => name)).toContain("docs/limits.md#rate-limit");
    const exists = (name: string) => {
      const [file = "", section = ""] = name.split("#");
      return sectionsOf(file).has(section);
    };
    expect(missing(named, exists)).toEqual([]);
  });

  it("run only the root's scripts and pnpm's own commands", () => {
    const named = QUOTED.flatMap(({ at, text }) => {
      const match = /^pnpm ([\w:-]+)/.exec(text);
      return match?.[1] === undefined ? [] : [{ at, name: match[1] }];
    });
    expect(named.map(({ name }) => name)).toContain("check");
    const known = new Set([...ROOT_SCRIPTS, ...PNPM_OWN]);
    expect(missing(named, (name) => known.has(name))).toEqual([]);
  });

  it("give commits only scopes that name a package's or a folder's own folder", () => {
    expect(COMMIT_TYPES).toContain("feat");
    const types = COMMIT_TYPES.join("|");
    const named = GUIDES.flatMap((guide) =>
      [...repoFile(guide).matchAll(new RegExp(`\\b(?:${types})\\(([\\w-]+)\\)!?:?`, "g"))].map(
        (match) => ({ at: guide, name: match[1] ?? "" }),
      ),
    );
    expect(named.map(({ name }) => name)).toContain("react");
    const folders = new Set([
      ...FOLDER_SCOPES,
      ...PACKAGE_FOLDERS.flatMap((folder) => readdirSync(path.join(ROOT, folder))),
    ]);
    expect(missing(named, (name) => folders.has(name))).toEqual([]);
  });

  it("import only the subpaths a workspace package exports", () => {
    const named = QUOTED.flatMap(({ at, text }) => {
      const match = /^(@(?:copypaste|lynstack)\/[\w-]+)(\/[\w./-]+)?(?:@[\w.]+)?$/.exec(text);
      if (match?.[1] === undefined || NOT_IMPORT_PATHS.has(text)) return [];
      const isOurs = match[1].startsWith("@copypaste/") || PACKAGES.has(match[1]);
      return isOurs ? [{ at, name: `${match[1]}${match[2] ?? ""}` }] : [];
    });
    expect(named.map(({ name }) => name)).toContain("@copypaste/protocol/api");
    expect(
      missing(named, (name) => {
        const [, pkg = "", subpath] = /^(@[\w-]+\/[\w-]+)(\/.*)?$/.exec(name) ?? [];
        const exported = PACKAGES.get(pkg);
        if (exported === undefined || subpath === undefined) return exported !== undefined;
        return exported.subpaths === null
          ? existsSync(path.join(ROOT, exported.folder, subpath))
          : exported.subpaths.has(`.${subpath}`);
      }),
    ).toEqual([]);
  });
});

/** Whether `repoFile` reads `guide`: false when turbo.json's test tasks don't hash it. */
function isRead(guide: string): boolean {
  try {
    repoFile(guide);
    return true;
  } catch {
    return false;
  }
}
