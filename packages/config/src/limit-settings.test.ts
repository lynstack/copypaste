import { DEFAULT_SITE_LIMITS, type SiteLimits } from "@copypaste/core/limits";
import { LoggableError } from "@copypaste/logger/exception";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineCopypasteConfig } from "./copypaste-config.ts";
import { fixed } from "./source.ts";
import { HOST_SOURCES } from "../test/host-sources.ts";

const appConfig = defineCopypasteConfig(HOST_SOURCES);
const DAY = 24 * 60;

// A host that takes files: one that names no store holds clips to none, whatever these say.
beforeEach(() => vi.stubEnv("STORAGE_DRIVER", "s3"));

describe("the site's limits", () => {
  it("takes the defaults with none set, and no limit on what the site holds", () => {
    expect(appConfig.siteLimits()).toEqual(DEFAULT_SITE_LIMITS);
    expect(appConfig.databaseSizeLimitBytes()).toBeNull();
    expect(appConfig.fileStorageLimitBytes()).toBeNull();
  });

  it.each<[string, Record<string, string>, Partial<SiteLimits>]>([
    ["text in KB", { CLIP_MAX_TEXT_KB: "600" }, { maxTextBytes: 600 * 1024 }],
    ["a file in MB", { CLIP_MAX_FILE_MB: "25" }, { maxFileBytes: 25 * 1024 * 1024 }],
    ["files", { CLIP_MAX_FILES: "3" }, { maxFiles: 3 }],
    ["days kept", { CLIP_KEPT_WHILE_USED_DAYS: "30" }, { keptWhileUsedDays: 30 }],
    ["days a file lasts", { CLIP_FILE_LIFETIME_DAYS: "2" }, { fileLifetimeDays: 2 }],
    ["devices", { LIVE_SYNC_MAX_DEVICES: "50" }, { maxLiveDevices: 50 }],
    ["read-only links", { CLIP_MAX_READ_LINKS: "8" }, { maxReadLinks: 8 }],
    ["write-only links", { CLIP_MAX_WRITE_LINKS: "5" }, { maxWriteLinks: 5 }],
    [
      "lifetimes in their order, spaces aside",
      { CLIP_LIFETIMES: "1h, 30m ,in-use,2d" },
      { lifetimes: [60, 30, null, 2 * DAY], defaultLifetime: 30 },
    ],
    ["the default named", { CLIP_DEFAULT_LIFETIME: "1d" }, { defaultLifetime: DAY }],
    ["keeping in use by default", { CLIP_DEFAULT_LIFETIME: "in-use" }, { defaultLifetime: null }],
    [
      "the default's 15m, offered, with lifetimes set and no default",
      { CLIP_LIFETIMES: "1h,15m" },
      { lifetimes: [60, 15], defaultLifetime: 15 },
    ],
    [
      "the shortest offered, with lifetimes set without 15m and no default",
      { CLIP_LIFETIMES: "in-use,1d,2h" },
      { lifetimes: [null, DAY, 120], defaultLifetime: 120 },
    ],
  ])("reads %s", (_, variables, read) => {
    for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);
    expect(appConfig.siteLimits()).toEqual({ ...DEFAULT_SITE_LIMITS, ...read });
  });

  it.each<[Record<string, string>, string]>([
    [{ CLIP_MAX_TEXT_KB: "0" }, "CLIP_MAX_TEXT_KB must be a whole number from 1 to 640"],
    [{ CLIP_MAX_TEXT_KB: "641" }, "CLIP_MAX_TEXT_KB must be a whole number from 1 to 640"],
    [{ CLIP_MAX_TEXT_KB: "1.5" }, "CLIP_MAX_TEXT_KB must be a whole number from 1 to 640"],
    [{ CLIP_MAX_FILE_MB: "4097" }, "CLIP_MAX_FILE_MB must be a whole number from 1 to 4096"],
    [{ CLIP_MAX_FILES: "ten" }, "CLIP_MAX_FILES must be a whole number from 1 to 100"],
    [
      { CLIP_KEPT_WHILE_USED_DAYS: "-1" },
      "CLIP_KEPT_WHILE_USED_DAYS must be a whole number from 1 to 365",
    ],
    [
      { CLIP_FILE_LIFETIME_DAYS: "0" },
      "CLIP_FILE_LIFETIME_DAYS must be a whole number from 1 to 365",
    ],
    [
      { LIVE_SYNC_MAX_DEVICES: "101" },
      "LIVE_SYNC_MAX_DEVICES must be a whole number from 1 to 100",
    ],
    [
      { CLIP_LIFETIMES: "15m,1w" },
      "CLIP_LIFETIMES must list lifetimes such as 15m, 1h, 7d or in-use, comma-separated",
    ],
    [{ CLIP_LIFETIMES: "15m,366d" }, "CLIP_LIFETIMES must each be 1 minute to 365 days"],
    [{ CLIP_LIFETIMES: "in-use" }, "CLIP_LIFETIMES must hold at least one that expires"],
    [{ CLIP_LIFETIMES: "1h,60m" }, "CLIP_LIFETIMES must not repeat"],
    [
      { CLIP_DEFAULT_LIFETIME: "soon" },
      "CLIP_DEFAULT_LIFETIME must be a lifetime such as 15m, 1h, 7d or in-use",
    ],
    [{ CLIP_DEFAULT_LIFETIME: "2h" }, "CLIP_DEFAULT_LIFETIME must be one of CLIP_LIFETIMES"],
    [
      { CLIP_LIFETIMES: "15m,1h", CLIP_DEFAULT_LIFETIME: "in-use" },
      "CLIP_DEFAULT_LIFETIME must be one of CLIP_LIFETIMES",
    ],
  ])("refuses %j", (variables, problem) => {
    for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);
    expect(() => appConfig.siteLimits()).toThrow(problem);
  });

  it("names every malformed limit at once", () => {
    vi.stubEnv("CLIP_MAX_FILES", "0");
    vi.stubEnv("LIVE_SYNC_MAX_DEVICES", "0");
    expect(() => appConfig.siteLimits()).toThrow(
      /^CLIP_MAX_FILES must .*; LIVE_SYNC_MAX_DEVICES must /,
    );
  });

  it("names a default the config file sets itself by its key", () => {
    const sources = {
      ...HOST_SOURCES,
      limits: { ...HOST_SOURCES.limits, lifetimes: fixed("1h"), defaultLifetime: fixed("1d") },
    };
    const read = () => defineCopypasteConfig(sources).siteLimits();
    expect(read).toThrow(/^defaultLifetime must be one of lifetimes$/);
    expect(read).toThrow(LoggableError);
  });

  it("reads what the site's files may hold together in MB as stores count them", () => {
    vi.stubEnv("FILE_STORAGE_LIMIT_MB", "1000");
    expect(appConfig.fileStorageLimitBytes()).toBe(1_000_000_000);
    for (const malformed of ["0", "1.5", "8GB"]) {
      vi.stubEnv("FILE_STORAGE_LIMIT_MB", malformed);
      expect(() => appConfig.fileStorageLimitBytes()).toThrow(
        /^FILE_STORAGE_LIMIT_MB must be a whole number of MB, 1 or more$/,
      );
    }
  });

  it("reads the database's size limit in MB as hosts count them", () => {
    vi.stubEnv("DATABASE_SIZE_LIMIT_MB", "8000");
    expect(appConfig.databaseSizeLimitBytes()).toBe(8_000_000_000);
    for (const malformed of ["0", "1.5", "8GB"]) {
      vi.stubEnv("DATABASE_SIZE_LIMIT_MB", malformed);
      expect(() => appConfig.databaseSizeLimitBytes()).toThrow(
        /^DATABASE_SIZE_LIMIT_MB must be a whole number of MB, 1 or more$/,
      );
    }
  });
});

describe("what each address may store in a day", () => {
  it("holds no address to anything when no amount is set, a header named or not", () => {
    expect(appConfig.addressBudgets()).toBeNull();
    vi.stubEnv("CLIENT_ADDRESS_HEADER", "x-forwarded-for");
    expect(appConfig.addressBudgets()).toBeNull();
  });

  it("reads the header's name in lower case, and each amount in MB as hosts count them", () => {
    vi.stubEnv("CLIENT_ADDRESS_HEADER", "X-Forwarded-For");
    vi.stubEnv("ADDRESS_DAILY_FILES_MB", "100");
    vi.stubEnv("ADDRESS_DAILY_CLIPS_MB", "10");
    vi.stubEnv("ADDRESS_DAILY_REWRITES_MB", "20");
    vi.stubEnv("ADDRESS_DAILY_READS_MB", "30");
    expect(appConfig.addressBudgets()).toEqual({
      header: "x-forwarded-for",
      dailyFileBytes: 100_000_000,
      dailyClipBytes: 10_000_000,
      dailyRewriteBytes: 20_000_000,
      dailyReadBytes: 30_000_000,
      siteDailyReadBytes: null,
    });
  });

  it.each([
    ["ADDRESS_DAILY_FILES_MB", "dailyFileBytes"],
    ["ADDRESS_DAILY_CLIPS_MB", "dailyClipBytes"],
    ["ADDRESS_DAILY_REWRITES_MB", "dailyRewriteBytes"],
    ["ADDRESS_DAILY_READS_MB", "dailyReadBytes"],
  ])("holds an address to %s alone when it is the one set", (name, key) => {
    vi.stubEnv("CLIENT_ADDRESS_HEADER", "x-forwarded-for");
    vi.stubEnv(name, "7");
    expect(appConfig.addressBudgets()).toEqual({
      header: "x-forwarded-for",
      dailyFileBytes: null,
      dailyClipBytes: null,
      dailyRewriteBytes: null,
      dailyReadBytes: null,
      siteDailyReadBytes: null,
      [key]: 7_000_000,
    });
  });

  it.each([
    "ADDRESS_DAILY_FILES_MB",
    "ADDRESS_DAILY_CLIPS_MB",
    "ADDRESS_DAILY_REWRITES_MB",
    "ADDRESS_DAILY_READS_MB",
    "SITE_DAILY_READS_MB",
  ])("refuses %s without a header to read the address from", (name) => {
    vi.stubEnv(name, "120");
    // Without an address every visitor would count as one: refused rather than hold them together.
    expect(() => appConfig.addressBudgets()).toThrow(
      new RegExp(`^${name} needs CLIENT_ADDRESS_HEADER: it is counted by address$`),
    );
  });

  it("names the first amount set when the header is missing", () => {
    vi.stubEnv("ADDRESS_DAILY_READS_MB", "30");
    vi.stubEnv("ADDRESS_DAILY_CLIPS_MB", "10");
    expect(() => appConfig.addressBudgets()).toThrow(
      /^ADDRESS_DAILY_CLIPS_MB needs CLIENT_ADDRESS_HEADER: it is counted by address$/,
    );
  });

  it("caps what the site sends every address together", () => {
    vi.stubEnv("CLIENT_ADDRESS_HEADER", "x-forwarded-for");
    vi.stubEnv("SITE_DAILY_READS_MB", "120");
    expect(appConfig.addressBudgets()).toMatchObject({ siteDailyReadBytes: 120_000_000 });
  });

  it.each([
    // [the site's cap, an address's as set, an address's as read], in MB
    ["a tenth of the site's, unset", "120", "", 12],
    ["a tenth of the site's, however large", "9000", "", 900],
    ["what it is set to, below the site's", "120", "119", 119],
  ])("gives an address %s", (_case, whole, own, read) => {
    vi.stubEnv("CLIENT_ADDRESS_HEADER", "x-forwarded-for");
    vi.stubEnv("SITE_DAILY_READS_MB", whole);
    vi.stubEnv("ADDRESS_DAILY_READS_MB", own);
    expect(appConfig.addressBudgets()).toMatchObject({ dailyReadBytes: read * 1_000_000 });
  });

  it("names the setting a config left out that a cap on the site's reads needs", () => {
    const { clientAddressHeader: _header, ...limits } = HOST_SOURCES.limits;
    vi.stubEnv("SITE_DAILY_READS_MB", "120");
    expect(() => defineCopypasteConfig({ ...HOST_SOURCES, limits }).addressBudgets()).toThrow(
      /^SITE_DAILY_READS_MB needs clientAddressHeader: it is counted by address$/,
    );
  });

  it("refuses an address's day of reads that reaches the site's, which one would spend", () => {
    vi.stubEnv("CLIENT_ADDRESS_HEADER", "x-forwarded-for");
    vi.stubEnv("SITE_DAILY_READS_MB", "120");
    vi.stubEnv("ADDRESS_DAILY_READS_MB", "120");
    expect(() => appConfig.addressBudgets()).toThrow(
      /^ADDRESS_DAILY_READS_MB must be below SITE_DAILY_READS_MB$/,
    );
  });

  it.each(["x forwarded for", "x-forwarded-for:", "địa-chỉ"])(
    "refuses %j as a header's name",
    (malformed) => {
      vi.stubEnv("CLIENT_ADDRESS_HEADER", malformed);
      expect(() => appConfig.addressBudgets()).toThrow(
        /^CLIENT_ADDRESS_HEADER must be a request header's name, such as x-forwarded-for$/,
      );
    },
  );

  it.each([
    "ADDRESS_DAILY_FILES_MB",
    "ADDRESS_DAILY_CLIPS_MB",
    "ADDRESS_DAILY_REWRITES_MB",
    "ADDRESS_DAILY_READS_MB",
    "SITE_DAILY_READS_MB",
  ])("refuses a malformed %s, with a header named or not", (name) => {
    for (const malformed of ["0", "1.5", "1GB"]) {
      vi.stubEnv(name, malformed);
      expect(() => appConfig.addressBudgets()).toThrow(
        new RegExp(`^${name} must be a whole number of MB, 1 or more$`),
      );
    }
  });

  it("holds no address to anything on a host whose config names no amount", () => {
    const {
      addressDailyFilesMb: _files,
      addressDailyClipsMb: _clips,
      addressDailyRewritesMb: _rewrites,
      addressDailyReadsMb: _reads,
      siteDailyReadsMb: _siteReads,
      ...limits
    } = HOST_SOURCES.limits;
    vi.stubEnv("CLIENT_ADDRESS_HEADER", "x-forwarded-for");
    vi.stubEnv("ADDRESS_DAILY_FILES_MB", "100");
    expect(defineCopypasteConfig({ ...HOST_SOURCES, limits }).addressBudgets()).toBeNull();
  });
});
