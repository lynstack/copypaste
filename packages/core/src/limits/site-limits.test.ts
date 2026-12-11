import { describe, expect, it } from "vitest";
import {
  FOLD_AFTER_BYTES,
  MAX_CRDT_STATE_BYTES,
  MAX_REQUEST_BODY_BYTES,
  MAX_SNAPSHOT_BYTES,
  MAX_STORED_CRDT_STATE_BYTES,
} from "./clip-limits.ts";
import {
  DEFAULT_SITE_LIMITS,
  fixedDefaultLifetime,
  keptWhileUsedRenewBelowMinutes,
  lifetimeName,
  longestLifetime,
  maxCrdtStateBytes,
  maxLinksOfKind,
  maxStoredCrdtStateBytes,
  NO_FILES,
  MAX_STORED_TEXT_BYTES,
  offersLifetime,
  parseLifetime,
  SITE_LIMIT_BOUNDS,
  siteLimitsProblems,
  takesFiles,
  type SiteLimits,
  withinBounds,
  withoutFiles,
} from "./site-limits.ts";

const DAY = 24 * 60;
const limits = (over: Partial<SiteLimits>): SiteLimits => ({ ...DEFAULT_SITE_LIMITS, ...over });

describe("siteLimitsProblems", () => {
  it("finds none in the defaults", () => {
    expect(siteLimitsProblems(DEFAULT_SITE_LIMITS)).toEqual([]);
  });

  const {
    maxTextBytes,
    maxFileBytes,
    maxFiles,
    keptWhileUsedDays,
    fileLifetimeDays,
    maxLiveDevices,
    maxReadLinks,
    maxWriteLinks,
  } = SITE_LIMIT_BOUNDS;
  it.each<[string, Partial<SiteLimits>, string[]]>([
    ["text at its least", { maxTextBytes: maxTextBytes.min }, []],
    ["text at its most", { maxTextBytes: maxTextBytes.max }, []],
    [
      "text below",
      { maxTextBytes: maxTextBytes.min - 1 },
      ["maxTextBytes must be a whole number 1024–655360"],
    ],
    [
      "text above",
      { maxTextBytes: maxTextBytes.max + 1 },
      ["maxTextBytes must be a whole number 1024–655360"],
    ],
    [
      "a file above",
      { maxFileBytes: maxFileBytes.max + 1 },
      ["maxFileBytes must be a whole number 1048576–4294967296"],
    ],
    // What a site with no file store has, which no operator sets by hand.
    ["no files", { maxFiles: NO_FILES }, []],
    ["files below none", { maxFiles: -1 }, ["maxFiles must be a whole number 1–100"]],
    ["files above", { maxFiles: maxFiles.max + 1 }, ["maxFiles must be a whole number 1–100"]],
    ["files in part", { maxFiles: 2.5 }, ["maxFiles must be a whole number 1–100"]],
    [
      "kept for no day",
      { keptWhileUsedDays: keptWhileUsedDays.min - 1 },
      ["keptWhileUsedDays must be a whole number 1–365"],
    ],
    ["a file for its most days", { fileLifetimeDays: fileLifetimeDays.max }, []],
    [
      "a file for longer",
      { fileLifetimeDays: fileLifetimeDays.max + 1 },
      ["fileLifetimeDays must be a whole number 1–365"],
    ],
    ["read-only links at their most", { maxReadLinks: maxReadLinks.max }, []],
    [
      "read-only links above",
      { maxReadLinks: maxReadLinks.max + 1 },
      ["maxReadLinks must be a whole number 1–8"],
    ],
    [
      "read-only links at none",
      { maxReadLinks: maxReadLinks.min - 1 },
      ["maxReadLinks must be a whole number 1–8"],
    ],
    ["write-only links at their most", { maxWriteLinks: maxWriteLinks.max }, []],
    [
      "write-only links above",
      { maxWriteLinks: maxWriteLinks.max + 1 },
      ["maxWriteLinks must be a whole number 1–8"],
    ],
    [
      "write-only links at none",
      { maxWriteLinks: maxWriteLinks.min - 1 },
      ["maxWriteLinks must be a whole number 1–8"],
    ],
    [
      "devices above",
      { maxLiveDevices: maxLiveDevices.max + 1 },
      ["maxLiveDevices must be a whole number 1–100"],
    ],
    [
      "only in use",
      { lifetimes: [null], defaultLifetime: null },
      ["lifetimes must hold at least one that expires"],
    ],
    [
      "none",
      { lifetimes: [] },
      ["lifetimes must hold at least one that expires", "defaultLifetime must be one of lifetimes"],
    ],
    ["a lifetime of 0", { lifetimes: [0, 15] }, ["lifetimes must each be 1 minute to 365 days"]],
    [
      "a lifetime past a year",
      { lifetimes: [15, 366 * DAY] },
      ["lifetimes must each be 1 minute to 365 days"],
    ],
    ["a lifetime twice", { lifetimes: [15, 15, null] }, ["lifetimes must not repeat"]],
    ["in use twice", { lifetimes: [15, null, null] }, ["lifetimes must not repeat"]],
    [
      "a default not offered",
      { defaultLifetime: 30 },
      ["defaultLifetime must be one of lifetimes"],
    ],
    ["in use by default, offered", { defaultLifetime: null }, []],
    [
      "in use by default, not offered",
      { lifetimes: [15], defaultLifetime: null },
      ["defaultLifetime must be one of lifetimes"],
    ],
  ])("%s", (_, over, problems) => {
    expect(siteLimitsProblems(limits(over))).toEqual(problems);
  });
});

describe("withinBounds", () => {
  it("takes whole numbers from the least to the most, both included", () => {
    expect(withinBounds("maxFiles", 1)).toBe(true);
    expect(withinBounds("maxFiles", 100)).toBe(true);
    expect(withinBounds("maxFiles", 0)).toBe(false);
    expect(withinBounds("maxFiles", 101)).toBe(false);
    expect(withinBounds("maxFiles", 1.5)).toBe(false);
    expect(withinBounds("maxFiles", Number.NaN)).toBe(false);
  });
});

describe("the text's most", () => {
  const { max } = SITE_LIMIT_BOUNDS.maxTextBytes;
  it("still fits one request encrypted, with a snapshot beside it", () => {
    expect(MAX_STORED_TEXT_BYTES + MAX_SNAPSHOT_BYTES).toBeLessThan(MAX_REQUEST_BODY_BYTES);
  });

  it("still fits one request plain, each character escaped to six bytes", () => {
    const escaped = JSON.stringify({ content: "\u0001".repeat(max) });
    expect(new TextEncoder().encode(escaped).length).toBeLessThan(MAX_REQUEST_BODY_BYTES);
  });
});

describe("a clip's CRDT state on a site", () => {
  const KB = 1024;
  const { min, max } = SITE_LIMIT_BOUNDS.maxTextBytes;
  it.each([
    ["the least text a site may take", min, 256 * KB],
    ["the most text the least state holds", 64 * KB, 256 * KB],
    ["a byte of text more", 64 * KB + 1, 256 * KB + 4],
    ["a text between", 128 * KB, 512 * KB],
    ["the default text", DEFAULT_SITE_LIMITS.maxTextBytes, MAX_CRDT_STATE_BYTES],
    ["the most text a site may take", max, MAX_CRDT_STATE_BYTES],
  ])("is capped for %s", (_, maxTextBytes, bytes) => {
    expect(maxCrdtStateBytes({ maxTextBytes })).toBe(bytes);
  });

  it("is stored as its ciphertext in base64, on the default site as on any", () => {
    expect(maxStoredCrdtStateBytes(DEFAULT_SITE_LIMITS)).toBe(MAX_STORED_CRDT_STATE_BYTES);
  });

  it("leaves a device room to fold a clip's updates before their cap refuses one", () => {
    expect(maxStoredCrdtStateBytes({ maxTextBytes: min })).toBeGreaterThan(FOLD_AFTER_BYTES);
  });
});

describe("takesFiles", () => {
  it("says a site takes files unless it holds clips to none", () => {
    expect(takesFiles(DEFAULT_SITE_LIMITS)).toBe(true);
    expect(takesFiles(limits({ maxFiles: 1 }))).toBe(true);
    expect(takesFiles(limits({ maxFiles: NO_FILES }))).toBe(false);
  });

  it("tells a site's limits without files, the rest as its operator set them", () => {
    const site = limits({ maxFiles: 7, maxTextBytes: 2048 });
    expect(withoutFiles(site)).toEqual({ ...site, maxFiles: NO_FILES });
    expect(takesFiles(withoutFiles(site))).toBe(false);
    expect(site.maxFiles).toBe(7);
  });

  it("is what no operator's setting says: below the least a site may set", () => {
    expect(NO_FILES).toBeLessThan(SITE_LIMIT_BOUNDS.maxFiles.min);
    expect(withinBounds("maxFiles", NO_FILES)).toBe(false);
  });
});

describe("maxLinksOfKind", () => {
  it("gives each kind of link its own limit", () => {
    const site = limits({ maxReadLinks: 3, maxWriteLinks: 5 });
    expect(maxLinksOfKind(site, "read")).toBe(3);
    expect(maxLinksOfKind(site, "write")).toBe(5);
  });
});

describe("lifetimes", () => {
  it("caps any expiry at the longest fixed lifetime offered", () => {
    expect(longestLifetime(limits({ lifetimes: [60, null, 30] }))).toBe(60);
  });

  it.each<[Partial<SiteLimits>, number]>([
    [{ lifetimes: [60, 30, null], defaultLifetime: 60 }, 60],
    [{ lifetimes: [60, 30, null], defaultLifetime: null }, 30],
  ])("takes the default when fixed, else the shortest fixed lifetime (%j)", (over, minutes) => {
    expect(fixedDefaultLifetime(limits(over))).toBe(minutes);
  });

  it("offers only the lifetimes listed", () => {
    const site = limits({ lifetimes: [15, 60], defaultLifetime: 15 });
    expect(offersLifetime(site, 60)).toBe(true);
    expect(offersLifetime(site, 30)).toBe(false);
    expect(offersLifetime(site, null)).toBe(false);
    expect(offersLifetime(DEFAULT_SITE_LIMITS, null)).toBe(true);
  });

  it.each<[number | null, string]>([
    [15, "15m"],
    [90, "90m"],
    [60, "1h"],
    [120, "2h"],
    [DAY, "1d"],
    [7 * DAY, "7d"],
    [DAY + 60, "25h"],
    [null, "in-use"],
  ])("names %j as %j, and reads it back", (lifetime, name) => {
    expect(lifetimeName(lifetime)).toBe(name);
    expect(parseLifetime(name)).toBe(lifetime);
  });

  it.each(["", "15", "m", "0m", "015m", "1w", "1.5h", "-1d", " 1d", "in use", "IN-USE"])(
    "reads no lifetime from %j",
    (name) => {
      expect(parseLifetime(name)).toBeUndefined();
    },
  );
});

describe("keptWhileUsedRenewBelowMinutes", () => {
  it.each<[number, number]>([
    [7, 6 * DAY],
    [30, 29 * DAY],
    [1, DAY / 2],
    [2, DAY],
    [3, 2 * DAY],
  ])("renews a clip kept %j days once less than %j minutes are left", (days, minutes) => {
    expect(keptWhileUsedRenewBelowMinutes(days)).toBe(minutes);
  });
});
