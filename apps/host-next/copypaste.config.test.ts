import { readFileSync } from "node:fs";
import {
  DATABASE_FULL_SHARE,
  DATABASE_SIZE_WARN_SHARE,
  DEFAULT_ADDRESS_DAILY_CLIP_BYTES,
  DEFAULT_ADDRESS_DAILY_FILE_BYTES,
  DEFAULT_ADDRESS_DAILY_READ_BYTES,
  DEFAULT_ADDRESS_DAILY_REWRITE_BYTES,
  DEFAULT_DATABASE_SIZE_LIMIT_BYTES,
  DEFAULT_FILE_STORAGE_LIMIT_BYTES,
  DEFAULT_SITE_LIMITS,
  lifetimeName,
  SITE_LIMIT_BOUNDS,
} from "@copypaste/core/limits";
import { doc } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import settings, { vercelObservabilitySettings } from "./copypaste.config";

// The rules of each setting are @copypaste/config's (its tests read them by these same names);
// these are this app's own: which variable each setting comes from, and Vercel's fallbacks.

/** The variables a file names: `.env.example`'s, or those `env("…")` reads. */
const variables = (path: string, pattern: RegExp) =>
  new Set([...readFileSync(path, "utf8").matchAll(pattern)].map((match) => match[1]));

// Set by Vercel itself, so never in .env.example.
const VERCEL_ONLY = [
  "NEXT_PUBLIC_VERCEL_OBSERVABILITY_BASEPATH",
  "NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG",
  "VERCEL",
  "VERCEL_DEPLOYMENT_ID",
  "VERCEL_PROJECT_PRODUCTION_URL",
];

const CONFIGURATION = "docs/configuration.md";
const FILE_STORAGE = "docs/file-storage.md";

/** The cells of the table row in `markdown` that starts with `` `name` ``, trimmed. */
function tableRow(markdown: string, name: string): string[] {
  const row = markdown.split("\n").find((line) => line.startsWith(`| \`${name}\``));
  if (!row) throw new Error(`No table row names ${name}`);
  return row
    .split("|")
    .slice(2, -1)
    .map((cell) => cell.trim());
}

/** The comment right above `name=` in .env.example, its lines joined by spaces. */
function exampleComment(name: string): string {
  const lines = readFileSync(".env.example", "utf8").split("\n");
  const comment: string[] = [];
  for (let at = lines.indexOf(`${name}=`) - 1; lines[at]?.startsWith("#"); at -= 1) {
    comment.unshift(lines[at]?.replace(/^#\s*/, "") ?? "");
  }
  return comment.join(" ");
}

const KB = 1024;
const MB = 1024 * KB;
const SITE = DEFAULT_SITE_LIMITS;
const BOUNDS = SITE_LIMIT_BOUNDS;
const range = ({ min, max }: { min: number; max: number }, unit = 1) =>
  [min / unit, max / unit] as const;
const lifetimes = SITE.lifetimes.map(lifetimeName).join(",");
const longest = lifetimeName(BOUNDS.lifetimeMinutes.max);
const shortest = lifetimeName(BOUNDS.lifetimeMinutes.min);

/**
 * Each limit's default and bounds as the code has them, as docs/configuration.md's table and
 * .env.example's comment write them.
 */
const LIMITS: Record<string, { table: [string, string]; example: string }> = {
  CLIP_MAX_TEXT_KB: {
    table: [`${SITE.maxTextBytes / KB}`, range(BOUNDS.maxTextBytes, KB).join("–")],
    example: `${range(BOUNDS.maxTextBytes, KB).join(" to ")} [${SITE.maxTextBytes / KB}]`,
  },
  CLIP_MAX_FILE_MB: {
    table: [`${SITE.maxFileBytes / MB}`, range(BOUNDS.maxFileBytes, MB).join("–")],
    example: `${range(BOUNDS.maxFileBytes, MB).join(" to ")} [${SITE.maxFileBytes / MB}]`,
  },
  CLIP_MAX_FILES: {
    table: [`${SITE.maxFiles}`, range(BOUNDS.maxFiles).join("–")],
    example: `${range(BOUNDS.maxFiles).join(" to ")} [${SITE.maxFiles}]`,
  },
  CLIP_LIFETIMES: {
    table: [`\`${lifetimes}\``, `${shortest}–${longest}, and \`in-use\``],
    example: `up to ${longest}, or in-use to keep it while it is opened or edited [${lifetimes}]`,
  },
  CLIP_DEFAULT_LIFETIME: {
    table: [
      `\`${lifetimeName(SITE.defaultLifetime)}\`, else the shortest offered`,
      "one of `CLIP_LIFETIMES`",
    ],
    example: `[${lifetimeName(SITE.defaultLifetime)} when offered, else the shortest offered]`,
  },
  CLIP_KEPT_WHILE_USED_DAYS: {
    table: [`${SITE.keptWhileUsedDays}`, range(BOUNDS.keptWhileUsedDays).join("–")],
    example: `${range(BOUNDS.keptWhileUsedDays).join(" to ")} [${SITE.keptWhileUsedDays}]`,
  },
  CLIP_FILE_LIFETIME_DAYS: {
    table: [`${SITE.fileLifetimeDays}`, range(BOUNDS.fileLifetimeDays).join("–")],
    example: `${range(BOUNDS.fileLifetimeDays).join(" to ")} [${SITE.fileLifetimeDays}]`,
  },
  LIVE_SYNC_MAX_DEVICES: {
    table: [`${SITE.maxLiveDevices}`, range(BOUNDS.maxLiveDevices).join("–")],
    example: `${range(BOUNDS.maxLiveDevices).join(" to ")} [${SITE.maxLiveDevices}]`,
  },
  CLIP_MAX_READ_LINKS: {
    table: [`${SITE.maxReadLinks}`, range(BOUNDS.maxReadLinks).join("–")],
    example: `${range(BOUNDS.maxReadLinks).join(" to ")} [${SITE.maxReadLinks}]`,
  },
  CLIP_MAX_WRITE_LINKS: {
    table: [`${SITE.maxWriteLinks}`, range(BOUNDS.maxWriteLinks).join("–")],
    example: `${range(BOUNDS.maxWriteLinks).join(" to ")} [${SITE.maxWriteLinks}]`,
  },
  DATABASE_SIZE_LIMIT_MB: {
    table: [
      `${DEFAULT_DATABASE_SIZE_LIMIT_BYTES / 1_000_000}`,
      `1 or more; a warning logs at ${DATABASE_SIZE_WARN_SHARE * 100}%`,
    ],
    example: `holds ${DATABASE_SIZE_WARN_SHARE * 100}% of it [${DEFAULT_DATABASE_SIZE_LIMIT_BYTES / 1_000_000},`,
  },
  FILE_STORAGE_LIMIT_MB: {
    table: [`${DEFAULT_FILE_STORAGE_LIMIT_BYTES / 1_000_000}`, "1 or more"],
    example: `until files expire [${DEFAULT_FILE_STORAGE_LIMIT_BYTES / 1_000_000},`,
  },
  ADDRESS_DAILY_FILES_MB: {
    table: [`${DEFAULT_ADDRESS_DAILY_FILE_BYTES / 1_000_000}`, "1 or more"],
    example: `1 or more [${DEFAULT_ADDRESS_DAILY_FILE_BYTES / 1_000_000}]`,
  },
  ADDRESS_DAILY_CLIPS_MB: {
    table: [`${DEFAULT_ADDRESS_DAILY_CLIP_BYTES / 1_000_000}`, "1 or more"],
    example: `1 or more [${DEFAULT_ADDRESS_DAILY_CLIP_BYTES / 1_000_000}]`,
  },
  ADDRESS_DAILY_REWRITES_MB: {
    table: [`${DEFAULT_ADDRESS_DAILY_REWRITE_BYTES / 1_000_000}`, "1 or more"],
    example: `1 or more [${DEFAULT_ADDRESS_DAILY_REWRITE_BYTES / 1_000_000}]`,
  },
  ADDRESS_DAILY_READS_MB: {
    table: [`${DEFAULT_ADDRESS_DAILY_READ_BYTES / 1_000_000}, or a tenth of the next`, "1 or more"],
    example: `1 or more [${DEFAULT_ADDRESS_DAILY_READ_BYTES / 1_000_000}], or a`,
  },
  SITE_DAILY_READS_MB: { table: ["no cap", "1 or more"], example: "1 or more [no cap]" },
};

describe("this app's settings", () => {
  it("reads every variable .env.example lists, and no other but Vercel's own", () => {
    const listed = variables(".env.example", /^([A-Z0-9_]+)=/gm);
    const read = variables("copypaste.config.ts", /env\("([A-Z0-9_]+)"/g);
    expect([...read].filter((name) => !listed.has(name)).sort()).toEqual(VERCEL_ONLY);
    expect([...listed].filter((name) => !read.has(name))).toEqual([]);
  });

  it("documents every variable it reads but Vercel's own, and none it doesn't", () => {
    const read = variables("copypaste.config.ts", /env\("([A-Z0-9_]+)"/g);
    const configuration = doc(CONFIGURATION);
    const named = `${configuration}\n${doc(FILE_STORAGE)}`;
    const tabled = [...configuration.matchAll(/^\| `([A-Z0-9_]+)`/gm)].map((match) => match[1]);
    expect([...read].filter((name) => !named.includes(`\`${name}\``)).sort()).toEqual(VERCEL_ONLY);
    expect(tabled.filter((name) => name !== undefined && !read.has(name))).toEqual([]);
  });

  it.each(Object.entries(LIMITS))(
    "states %s's default and bounds as the code has them",
    (name, { table, example }) => {
      expect(tableRow(doc(CONFIGURATION), name)).toEqual(table);
      expect(exampleComment(name)).toContain(example);
    },
  );

  it("states the shares of the database's size limit as the code has them", () => {
    const configuration = doc(CONFIGURATION);
    const full = DATABASE_FULL_SHARE * 100;
    expect(configuration).toContain(`Once it holds ${full}%, no new clip is made (\`siteFull\`)`);
    expect(configuration).toContain(
      `takes no new clip past ${(DEFAULT_DATABASE_SIZE_LIMIT_BYTES * DATABASE_FULL_SHARE) / 1_000_000} MB`,
    );
    expect(exampleComment("DATABASE_SIZE_LIMIT_MB")).toContain(`once it holds ${full}%`);
  });

  it("puts the site at SITE_URL, else at the production domain Vercel names, else at localhost", () => {
    vi.stubEnv("SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    expect(settings.site.url().href).toBe("http://localhost:27100/");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "copypaste.example");
    expect(settings.site.url().href).toBe("https://copypaste.example/");
    vi.stubEnv("SITE_URL", "https://paste.example.org");
    expect(settings.site.url().href).toBe("https://paste.example.org/");
    vi.stubEnv("SITE_URL", "paste.example.org");
    expect(() => settings.site.url()).toThrow("SITE_URL must be a URL");
  });

  it("names the deployment NEXT_DEPLOYMENT_ID gives, else Vercel's, else none", () => {
    vi.stubEnv("NEXT_DEPLOYMENT_ID", "");
    vi.stubEnv("VERCEL_DEPLOYMENT_ID", "");
    expect(settings.site.deploymentId()).toBeNull();
    vi.stubEnv("VERCEL_DEPLOYMENT_ID", "dpl_abc");
    expect(settings.site.deploymentId()).toBe("dpl_abc");
    vi.stubEnv("NEXT_DEPLOYMENT_ID", "3d03d09");
    expect(settings.site.deploymentId()).toBe("3d03d09");
  });

  it("gives Vercel's observability settings only on Vercel, each as set", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_OBSERVABILITY_BASEPATH", "/_vercel");
    expect(vercelObservabilitySettings()).toBeNull();
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG", "");
    expect(vercelObservabilitySettings()).toStrictEqual({ basePath: "/_vercel" });
    vi.stubEnv("NEXT_PUBLIC_VERCEL_OBSERVABILITY_BASEPATH", "");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG", "{}");
    expect(vercelObservabilitySettings()).toStrictEqual({ configString: "{}" });
  });
});
