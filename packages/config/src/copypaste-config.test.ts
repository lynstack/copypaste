import { generateKeyPairSync } from "node:crypto";
import { NO_FILES } from "@copypaste/core/limits";
import { LoggableError } from "@copypaste/logger/exception";
import { describe, expect, it, vi } from "vitest";
import { BUILD_VARIABLE, definedAs, PUBLIC_BUILD_VARIABLE } from "./at-build.ts";
import { defineCopypasteConfig } from "./copypaste-config.ts";
import { fixed } from "./source.ts";
import { HOST_SOURCES } from "../test/host-sources.ts";
import { stubBuild as stubWritten } from "../test/stub-build.ts";

const appConfig = defineCopypasteConfig(HOST_SOURCES);

/** An R2 bucket, set as S3 settings the way docs/file-storage.md says. */
function stubR2() {
  vi.stubEnv("STORAGE_DRIVER", "s3");
  vi.stubEnv("S3_ENDPOINT", "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
  vi.stubEnv("S3_REGION", "auto");
  vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
  vi.stubEnv("S3_ACCESS_KEY_ID", "id");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
  vi.stubEnv("S3_BUCKET", "files");
  vi.stubEnv("S3_PUBLIC_URL", "");
}

const store = () => appConfig.storage();

describe("the settings, read", () => {
  it("names each missing variable, counting an empty one as missing", () => {
    vi.stubEnv("DB_DRIVER", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    expect(() => appConfig.db()).toThrow("Missing SUPABASE_SECRET_KEY");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service");
    expect(appConfig.db()).toEqual({
      driver: "postgrest",
      url: "https://example.supabase.co/rest/v1",
      token: null,
      apiKey: "service",
    });
  });

  it("reads a Supabase project's REST API from its URL however it ends, refusing a malformed one", () => {
    vi.stubEnv("DB_DRIVER", "");
    vi.stubEnv("POSTGREST_URL", "");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co/");
    expect(appConfig.db()).toMatchObject({ url: "https://example.supabase.co/rest/v1" });
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "example.supabase.co");
    expect(() => appConfig.db()).toThrow(/^NEXT_PUBLIC_SUPABASE_URL must be an http\(s\) URL/);
  });

  it("reads a PostgREST API of its own, sending it no Supabase key", () => {
    vi.stubEnv("DB_DRIVER", "postgrest");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service");
    vi.stubEnv("POSTGREST_URL", "https://api.example.com");
    vi.stubEnv("POSTGREST_TOKEN", "");
    vi.stubEnv("POSTGREST_API_KEY", "");
    expect(() => appConfig.db()).toThrow(/^Missing POSTGREST_TOKEN$/);
    vi.stubEnv("POSTGREST_TOKEN", "jwt");
    expect(appConfig.db()).toEqual({
      driver: "postgrest",
      url: "https://api.example.com",
      token: "jwt",
      apiKey: null,
    });
    vi.stubEnv("POSTGREST_API_KEY", "gateway-key");
    expect(appConfig.db()).toMatchObject({ apiKey: "gateway-key" });
    vi.stubEnv("POSTGREST_URL", "https://api.example.com/");
    expect(appConfig.db()).toMatchObject({ url: "https://api.example.com" });
    vi.stubEnv("POSTGREST_URL", "ftp://api.example.com");
    expect(() => appConfig.db()).toThrow(/^POSTGREST_URL must be an http\(s\) URL/);
  });

  it("names each variable that is not set at all, as it names an empty one", () => {
    vi.stubEnv("DB_DRIVER", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
    expect(() => appConfig.db()).toThrow(
      /^Missing NEXT_PUBLIC_SUPABASE_URL; Missing SUPABASE_SECRET_KEY$/,
    );
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_ENDPOINT", undefined);
    vi.stubEnv("S3_BUCKET", undefined);
    expect(() => appConfig.storage()).toThrow(/^Missing S3_ENDPOINT; .*Missing S3_BUCKET/);
  });

  it("reads an unset or empty optional variable as null, and checks a set one", () => {
    stubR2();
    expect(store().publicOrigin).toBeNull();
    vi.stubEnv("S3_PUBLIC_URL", "files.example.com");
    expect(store().publicOrigin).toBe("https://files.example.com");
    vi.stubEnv("S3_PUBLIC_URL", "files.example.com/path");
    expect(() => store()).toThrow(/^S3_PUBLIC_URL must be a host name, e.g. files.example.com/);
  });

  it("reads a files proxy's origin, local ones included, never anything a CSP could carry more of", () => {
    stubR2();
    const origin = (value: string) => {
      vi.stubEnv("S3_PUBLIC_URL", value);
      try {
        return store().publicOrigin;
      } catch {
        return "refused";
      }
    };
    expect(origin("https://files.example.com")).toBe("https://files.example.com");
    expect(origin("http://localhost:8787")).toBe("http://localhost:8787");
    expect(origin("localhost:8787")).toBe("https://localhost:8787");
    for (const refused of [
      "https://Files.example.com",
      "https://files.example.com/",
      "https://files.example.com 'unsafe-eval'",
      "https://user@files.example.com",
      "ftp://files.example.com",
      "files.example.com;",
    ]) {
      expect(origin(refused), refused).toBe("refused");
    }
  });

  it("reads R2's settings as an S3 store's: its bucket in the path, in region auto", () => {
    stubR2();
    expect(appConfig.storage()).toEqual({
      driver: "s3",
      endpoint: new URL("https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com"),
      region: "auto",
      bucket: "files",
      accessKeyId: "id",
      secretAccessKey: "secret",
      forcePathStyle: true,
      publicOrigin: null,
    });
  });

  it("reads an S3 endpoint with its path, and path style only when asked", () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_ENDPOINT", "http://127.0.0.1:54321/storage/v1/s3");
    vi.stubEnv("S3_REGION", "local");
    vi.stubEnv("S3_BUCKET", "files");
    vi.stubEnv("S3_ACCESS_KEY_ID", "id");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
    vi.stubEnv("S3_FORCE_PATH_STYLE", "");
    vi.stubEnv("S3_PUBLIC_URL", "");
    const store = appConfig.storage();
    expect(store.endpoint.href).toBe("http://127.0.0.1:54321/storage/v1/s3");
    expect(store).toMatchObject({
      driver: "s3",
      region: "local",
      forcePathStyle: false,
      publicOrigin: null,
    });
    vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
    vi.stubEnv("S3_PUBLIC_URL", "http://localhost:8787");
    expect(appConfig.storage()).toMatchObject({
      forcePathStyle: true,
      publicOrigin: "http://localhost:8787",
    });
    vi.stubEnv("S3_FORCE_PATH_STYLE", "yes");
    expect(() => appConfig.storage()).toThrow("S3_FORCE_PATH_STYLE must be true or false");
  });

  it.each(["s3.example.com", "ftp://s3.example.com", "https://s3.example.com/?x=1"])(
    "refuses the S3 endpoint %s",
    (endpoint) => {
      vi.stubEnv("STORAGE_DRIVER", "s3");
      vi.stubEnv("S3_ENDPOINT", endpoint);
      expect(() => appConfig.storage()).toThrow(/^S3_ENDPOINT must be an http\(s\) URL/);
    },
  );

  it.each([
    ["the bucket's own host", {}, "https://files.s3.example.com"],
    ["the bucket in the path", { S3_FORCE_PATH_STYLE: "true" }, "https://s3.example.com"],
    ["a files proxy", { S3_PUBLIC_URL: "files.example.com" }, "https://files.example.com"],
  ])(
    "names where the browser reaches files, without the settings only the driver needs: %s",
    (_, settings, origin) => {
      stubR2();
      vi.stubEnv("S3_ENDPOINT", "https://s3.example.com/api");
      vi.stubEnv("S3_FORCE_PATH_STYLE", "");
      for (const driverOnly of ["S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) {
        vi.stubEnv(driverOnly, "");
      }
      for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
      expect(appConfig.fileOrigins()).toEqual([origin]);
      expect(() => store()).toThrow(
        /^Missing S3_REGION; Missing S3_ACCESS_KEY_ID; Missing S3_SECRET_ACCESS_KEY$/,
      );
    },
  );

  it.each(["none", ""])("names no origin of files with the storage driver %j", (driver) => {
    stubR2();
    vi.stubEnv("STORAGE_DRIVER", driver);
    expect(appConfig.fileOrigins()).toEqual([]);
    expect(() => store()).toThrow("File storage is off: this host reaches no file store");
  });

  it.each([
    ["STORAGE_DRIVER", "dropbox", "STORAGE_DRIVER must be one of s3, none"],
    ["S3_ENDPOINT", "", "Missing S3_ENDPOINT"],
    ["S3_BUCKET", "", "Missing S3_BUCKET"],
    ["S3_BUCKET", "x https://evil.example", "S3_BUCKET must be 3 to 63 lowercase letters"],
    ["S3_FORCE_PATH_STYLE", "yes", "S3_FORCE_PATH_STYLE must be true or false"],
    ["S3_PUBLIC_URL", "files.example.com/path", "S3_PUBLIC_URL must be a host name"],
  ])("refuses to name the origins of files with %s %j", (name, value, refusal) => {
    stubR2();
    vi.stubEnv(name, value);
    expect(() => appConfig.fileOrigins()).toThrow(refusal);
  });

  it("refuses a bucket that could not be part of a host name", () => {
    stubR2();
    vi.stubEnv("S3_BUCKET", "files.example-1");
    expect(store().bucket).toBe("files.example-1");
    for (const bucket of ["MyBucket", "x https://evil.example; img-src *", "ab"]) {
      vi.stubEnv("S3_BUCKET", bucket);
      expect(() => store()).toThrow(/^S3_BUCKET must be 3 to 63 lowercase letters/);
    }
  });

  it.each([
    ["DB_DRIVER", () => appConfig.db(), "DB_DRIVER must be one of postgrest, postgres"],
    ["STORAGE_DRIVER", () => appConfig.storage(), "STORAGE_DRIVER must be one of s3, none"],
    [
      "NEXT_PUBLIC_REALTIME_DRIVER",
      () => appConfig.liveSync.realtime(),
      "NEXT_PUBLIC_REALTIME_DRIVER must be one of supabase, copypaste",
    ],
  ])("refuses a %s no driver has, naming those there are", (name, read, refusal) => {
    vi.stubEnv(name, "COPYPASTE");
    expect(read).toThrow(refusal);
  });

  it("reads the realtime driver the host names", () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "supabase");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service");
    expect(appConfig.liveSync.realtime()).toEqual({
      driver: "supabase",
      url: "https://x.supabase.co",
      secretKey: "service",
    });
  });

  it.each([
    ["wss://realtime.example.com", "https://realtime.example.com"],
    ["ws://localhost:27101", "http://localhost:27101"],
    ["wss://realtime.example.com/", null],
    ["wss://realtime.example.com/socket", null],
    ["https://realtime.example.com", null],
    ["wss://Realtime.example.com", null],
    ["wss://realtime.example.com 'unsafe-eval'", null],
  ])("reads NEXT_PUBLIC_REALTIME_URL %j as the origin %j", (url, httpOrigin) => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", url);
    vi.stubEnv("REALTIME_SERVER_SECRET", "s".repeat(32));
    if (httpOrigin === null) {
      expect(() => appConfig.liveSync.realtime()).toThrow(
        /^NEXT_PUBLIC_REALTIME_URL must be a ws:\/\/ or wss:\/\/ origin/,
      );
    } else {
      expect(appConfig.liveSync.realtime()).toEqual({
        driver: "copypaste",
        httpOrigin,
        serverSecret: "s".repeat(32),
      });
    }
  });

  it.each([
    ["", "http://realtime.example.com"],
    ["http://realtime:27101", "http://realtime:27101"],
  ])(
    "announces through REALTIME_INTERNAL_URL %j, else the browsers' origin: %j",
    (internalUrl, httpOrigin) => {
      vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
      vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "ws://realtime.example.com");
      vi.stubEnv("REALTIME_SERVER_SECRET", "s".repeat(32));
      vi.stubEnv("REALTIME_INTERNAL_URL", internalUrl);
      expect(appConfig.liveSync.realtime()).toEqual({
        driver: "copypaste",
        httpOrigin,
        serverSecret: "s".repeat(32),
      });
    },
  );

  it("refuses a REALTIME_INTERNAL_URL that is not an http(s) origin", () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "ws://realtime.example.com");
    vi.stubEnv("REALTIME_SERVER_SECRET", "s".repeat(32));
    vi.stubEnv("REALTIME_INTERNAL_URL", "ws://realtime:27101");
    expect(() => appConfig.liveSync.realtime()).toThrow(
      "REALTIME_INTERNAL_URL must be an http:// or https:// origin, e.g. http://realtime:27101",
    );
  });

  it("refuses a realtime server secret shorter than 32 characters", () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "ws://localhost:27101");
    vi.stubEnv("REALTIME_SERVER_SECRET", "s".repeat(31));
    expect(() => appConfig.liveSync.realtime()).toThrow(
      "REALTIME_SERVER_SECRET must be at least 32 characters",
    );
  });

  it.each([
    ["postgresql://app:secret@db:5432/copypaste", null],
    ["postgres://db/copypaste", null],
    ["", "Missing DATABASE_URL"],
    ["mysql://db/copypaste", "DATABASE_URL must be a postgres:// or postgresql:// URL"],
    ["postgres://db/copy paste", "DATABASE_URL must be a postgres:// or postgresql:// URL"],
  ])("reads DATABASE_URL %j, refusing it with %j", (url, refusal) => {
    vi.stubEnv("DB_DRIVER", "postgres");
    vi.stubEnv("DATABASE_URL", url);
    if (refusal === null) {
      expect(appConfig.db()).toEqual({ driver: "postgres", url, poolMax: 10, pooler: "session" });
    } else expect(() => appConfig.db()).toThrow(refusal);
  });

  it.each([
    ["25", "transaction", { poolMax: 25, pooler: "transaction" }],
    ["", "", { poolMax: 10, pooler: "session" }],
    ["0", "", "DATABASE_POOL_MAX must be a whole number from 1 to 1000"],
    ["", "statement", "DATABASE_POOLER must be one of session, transaction"],
  ])("reads DATABASE_POOL_MAX %j and DATABASE_POOLER %j as %j", (poolMax, pooler, read) => {
    vi.stubEnv("DB_DRIVER", "postgres");
    vi.stubEnv("DATABASE_URL", "postgres://db/copypaste");
    vi.stubEnv("DATABASE_POOL_MAX", poolMax);
    vi.stubEnv("DATABASE_POOLER", pooler);
    if (typeof read === "string") expect(() => appConfig.db()).toThrow(read);
    else
      expect(appConfig.db()).toEqual({
        driver: "postgres",
        url: "postgres://db/copypaste",
        ...read,
      });
  });

  it("reads the signing key from REALTIME_SIGNING_KEY", () => {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = privateKey.export({ format: "jwk" });
    vi.stubEnv("REALTIME_SIGNING_KEY", JSON.stringify({ ...jwk, kid: "k" }));
    expect(appConfig.liveSync.signingJwk()).toMatchObject({ kty: "EC", crv: "P-256", kid: "k" });
    vi.stubEnv("REALTIME_SIGNING_KEY", "{}");
    expect(() => appConfig.liveSync.signingJwk()).toThrow(
      /^REALTIME_SIGNING_KEY must be a P-256 private JWK with a kid$/,
    );
    vi.stubEnv("REALTIME_SIGNING_KEY", "");
    expect(() => appConfig.liveSync.signingJwk()).toThrow(/^Missing REALTIME_SIGNING_KEY$/);
  });

  it("reads the channels' key from REALTIME_TOPIC_SECRET, refused without it", () => {
    vi.stubEnv("REALTIME_TOPIC_SECRET", "s".repeat(32));
    expect(appConfig.liveSync.topicSecret()).toBe("s".repeat(32));
    vi.stubEnv("REALTIME_TOPIC_SECRET", "s".repeat(31));
    expect(() => appConfig.liveSync.topicSecret()).toThrow(
      "REALTIME_TOPIC_SECRET must be at least 32 characters",
    );
    vi.stubEnv("REALTIME_TOPIC_SECRET", "");
    expect(() => appConfig.liveSync.topicSecret()).toThrow("Missing REALTIME_TOPIC_SECRET");
  });

  // [STORAGE_DRIVER, whether the host runs a file store]
  it.each([
    ["none", false],
    // Unset: no driver is the default.
    ["", false],
    ["s3", true],
    // Malformed: on, so it throws where the store is read rather than passing for none.
    ["nonee", true],
  ])("runs a file store with STORAGE_DRIVER %j: %j", (driver, has) => {
    // Its settings say nothing of it: unset, a host that runs one fails where it reads them.
    vi.stubEnv("S3_BUCKET", "");
    vi.stubEnv("STORAGE_DRIVER", driver);
    expect(appConfig.hasFileStore()).toBe(has);
  });

  it.each(["none", ""])(
    "has no file store's settings, and takes no files, with the driver %j",
    (driver) => {
      vi.stubEnv("CLIP_MAX_FILES", "7");
      vi.stubEnv("STORAGE_DRIVER", "s3");
      const set = appConfig.siteLimits();
      expect(set.maxFiles).toBe(7);
      vi.stubEnv("STORAGE_DRIVER", driver);
      expect(() => appConfig.storage()).toThrow(
        new LoggableError("File storage is off: this host reaches no file store"),
      );
      expect(appConfig.siteLimits()).toEqual({ ...set, maxFiles: NO_FILES });
    },
  );

  // [NEXT_PUBLIC_REALTIME_DRIVER, whether live sync is on]
  it.each([
    ["none", false],
    // Unset: no driver is the default.
    ["", false],
    ["supabase", true],
    ["copypaste", true],
    // Malformed: on, so it throws where the driver is read rather than passing for off.
    ["nonee", true],
  ])("runs live sync with NEXT_PUBLIC_REALTIME_DRIVER %j: %j", (driver, on) => {
    // Its secrets say nothing of it: unset, a host that runs live sync fails where it reads them.
    vi.stubEnv("REALTIME_SIGNING_KEY", "");
    vi.stubEnv("REALTIME_TOPIC_SECRET", "");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", driver);
    expect(appConfig.liveSync.on()).toBe(on);
  });

  it.each(["none", ""])("has no realtime server's settings with the driver %j", (driver) => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", driver);
    expect(() => appConfig.liveSync.realtime()).toThrow(
      new LoggableError("Live sync is off: this host reaches no realtime server"),
    );
  });

  it("gives the page each public setting as set, leaving out those unset", () => {
    vi.stubEnv("COPYPASTE_BASE_PATH", "");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "wss://realtime.example.com");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_STUN_URLS", "stun:stun.example.com:3478");
    expect(appConfig.clientConfig()).toStrictEqual({
      basePath: "",
      realtimeDriver: "copypaste",
      realtimeUrl: "wss://realtime.example.com",
      supabaseUrl: "https://x.supabase.co",
      stunUrls: "stun:stun.example.com:3478",
    });
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_key");
    vi.stubEnv("NEXT_PUBLIC_STUN_URLS", "");
    expect(appConfig.clientConfig()).toStrictEqual({
      basePath: "",
      supabasePublishableKey: "sb_publishable_key",
    });
    vi.stubEnv("COPYPASTE_BASE_PATH", "/paste");
    expect(appConfig.clientConfig().basePath).toBe("/paste");
  });

  it.each([
    ["Acme Paste", "Acme Paste"],
    ["Cửa hàng dán", "Cửa hàng dán"],
    ["x".repeat(40), "x".repeat(40)],
  ])("gives the pages the name the site sets, %j", (value, name) => {
    vi.stubEnv("SITE_NAME", value);
    expect(appConfig.clientConfig().siteName).toBe(name);
  });

  it("leaves the name out for a site that sets none, so the pages show their own", () => {
    vi.stubEnv("SITE_NAME", "");
    expect(appConfig.clientConfig()).not.toHaveProperty("siteName");
  });

  it("leaves the name out for a host whose config names no source of one", () => {
    vi.stubEnv("SITE_NAME", "Acme Paste");
    const { name: _, ...site } = HOST_SOURCES.site;
    const config = defineCopypasteConfig({ ...HOST_SOURCES, site });
    expect(config.clientConfig()).not.toHaveProperty("siteName");
  });

  it.each([
    ["x".repeat(41), "SITE_NAME must be at most 40 characters"],
    ["Acme\nPaste", "SITE_NAME must hold no control characters, such as a line break"],
  ])("refuses the name %j, at build too", (value, refusal) => {
    vi.stubEnv("SITE_NAME", value);
    expect(() => appConfig.clientConfig()).toThrow(refusal);
    expect(() => appConfig.writtenAtBuild()).toThrow(refusal);
  });

  it.each([
    ["", "en", undefined],
    ["en", "en", "en"],
    ["vi", "vi", "vi"],
  ])("reads the site's language %j as %j", (value, locale, given) => {
    vi.stubEnv("DEFAULT_LANGUAGE", value);
    expect(appConfig.defaultLocale()).toBe(locale);
    expect(appConfig.clientConfig().defaultLocale).toBe(given);
  });

  it("gives the pages the site's pages on its terms it sets, and none it doesn't", () => {
    vi.stubEnv("PRIVACY_POLICY_URL", "/privacy");
    vi.stubEnv("TERMS_URL", "");
    expect(appConfig.clientConfig().legalLinks).toEqual({ privacy: "/privacy" });
    vi.stubEnv("TERMS_URL", "https://example.org/terms?lang=vi");
    expect(appConfig.clientConfig().legalLinks).toEqual({
      privacy: "/privacy",
      terms: "https://example.org/terms?lang=vi",
    });
    vi.stubEnv("PRIVACY_POLICY_URL", "");
    vi.stubEnv("TERMS_URL", "");
    expect(appConfig.clientConfig()).not.toHaveProperty("legalLinks");
  });

  it.each([
    "javascript:alert(1)",
    "http://example.org/terms",
    "//example.org/terms",
    "/\\example.org",
    "privacy",
    "/terms of use",
    "https://",
    "mailto:legal@example.org",
    "javascript:void('https://example.org')",
    "https://example.org/terms of use",
  ])("refuses %j as a page on the site's terms, at build too", (value) => {
    vi.stubEnv("TERMS_URL", value);
    const refusal =
      "TERMS_URL must be an https:// address, or a path on this site such as /privacy";
    expect(() => appConfig.clientConfig()).toThrow(refusal);
    expect(() => appConfig.writtenAtBuild()).toThrow(refusal);
  });

  it("links no page on the terms of a host whose config names no source of one", () => {
    vi.stubEnv("PRIVACY_POLICY_URL", "/privacy");
    const { legal: _, ...site } = HOST_SOURCES.site;
    const config = defineCopypasteConfig({ ...HOST_SOURCES, site });
    expect(config.clientConfig()).not.toHaveProperty("legalLinks");
  });

  it("gives the site's brand colors, each with the text on it", () => {
    vi.stubEnv("BRAND_COLOR_LIGHT", "#006b55");
    vi.stubEnv("BRAND_COLOR_DARK", "");
    expect(appConfig.site.brand()).toEqual({
      light: { primary: "#006b55", primaryForeground: "oklch(1 0 0)" },
    });
  });

  it("brands no theme of a host whose config names no source of a brand color", () => {
    vi.stubEnv("BRAND_COLOR_LIGHT", "#00785f");
    const { brand: _, ...site } = HOST_SOURCES.site;
    expect(defineCopypasteConfig({ ...HOST_SOURCES, site }).site.brand()).toEqual({});
  });

  it("refuses a brand color that doesn't read on its theme, at build too", () => {
    vi.stubEnv("BRAND_COLOR_DARK", "#00785f");
    const refusal = "BRAND_COLOR_DARK reads 3.5:1 on the dark theme's background";
    expect(() => appConfig.site.brand()).toThrow(refusal);
    expect(() => appConfig.writtenAtBuild()).toThrow(refusal);
  });

  it("gives the page no STUN servers from a host whose config names no source of them", () => {
    vi.stubEnv("NEXT_PUBLIC_STUN_URLS", "stun:stun.example.com:3478");
    const { stunUrls: _, ...liveSync } = HOST_SOURCES.liveSync;
    const config = defineCopypasteConfig({ ...HOST_SOURCES, liveSync });
    expect(config.clientConfig()).not.toHaveProperty("stunUrls");
  });

  it("refuses STUN servers it can't read at build, naming the setting", () => {
    vi.stubEnv("NEXT_PUBLIC_STUN_URLS", "turn:relay.example.com");
    expect(() => appConfig.writtenAtBuild()).toThrow(
      /^NEXT_PUBLIC_STUN_URLS must be up to 4 stun: or stuns: URLs/,
    );
    vi.stubEnv("NEXT_PUBLIC_STUN_URLS", "stun:a.example stun:b.example");
    vi.stubEnv("SITE_URL", "https://paste.example.org");
    expect(() => appConfig.writtenAtBuild()).not.toThrow();
  });

  it("refuses a language the site doesn't speak, at build too", () => {
    vi.stubEnv("DEFAULT_LANGUAGE", "fr");
    const refusal = "DEFAULT_LANGUAGE must be one of en, vi";
    expect(() => appConfig.defaultLocale()).toThrow(refusal);
    expect(() => appConfig.writtenAtBuild()).toThrow(refusal);
  });

  it("speaks English for a host whose config names no source of a language", () => {
    vi.stubEnv("DEFAULT_LANGUAGE", "vi");
    const { language: _, ...site } = HOST_SOURCES.site;
    const config = defineCopypasteConfig({ ...HOST_SOURCES, site });
    expect(config.defaultLocale()).toBe("en");
    expect(config.clientConfig()).not.toHaveProperty("defaultLocale");
  });

  it("gives the pages the address abuse is reported to, once set, and refuses one malformed", () => {
    vi.stubEnv("ABUSE_CONTACT_EMAIL", "");
    expect(appConfig.clientConfig()).not.toHaveProperty("abuseEmail");
    vi.stubEnv("ABUSE_CONTACT_EMAIL", "abuse@example.org");
    expect(appConfig.clientConfig().abuseEmail).toBe("abuse@example.org");
    vi.stubEnv("ABUSE_CONTACT_EMAIL", "abuse");
    const refusal = "ABUSE_CONTACT_EMAIL must be an email address such as abuse@example.com";
    expect(() => appConfig.clientConfig()).toThrow(refusal);
    expect(() => appConfig.writtenAtBuild()).toThrow(refusal);
  });

  it("shows no address to report abuse to for a host whose config names no source of one", () => {
    vi.stubEnv("ABUSE_CONTACT_EMAIL", "abuse@example.org");
    const { abuseEmail: _, ...site } = HOST_SOURCES.site;
    const config = defineCopypasteConfig({ ...HOST_SOURCES, site });
    expect(config.clientConfig()).not.toHaveProperty("abuseEmail");
  });

  it.each([
    [undefined, ""],
    ["", ""],
    ["/paste", "/paste"],
    ["/tools/paste", "/tools/paste"],
  ])("reads the base path %j as %j", (value, path) => {
    vi.stubEnv("COPYPASTE_BASE_PATH", value);
    expect(appConfig.basePath()).toBe(path);
  });

  it.each(["paste", "/paste/", "/", "/a b", "/paste?x", "//paste"])(
    "refuses the base path %j, naming the variable and the form it takes",
    (value) => {
      vi.stubEnv("COPYPASTE_BASE_PATH", value);
      expect(() => appConfig.basePath()).toThrow(
        "COPYPASTE_BASE_PATH must be a path such as /paste: a slash first, none last",
      );
    },
  );

  it.each(["/api", "/API/paste", "/_next", "/favicon.ico", "/copypaste-app", "/Copypaste-App/x"])(
    "refuses the base path %j, which the site's root serves",
    (value) => {
      vi.stubEnv("COPYPASTE_BASE_PATH", value);
      expect(() => appConfig.basePath()).toThrow(
        "COPYPASTE_BASE_PATH can't start with a path the site's root serves (/api, /copypaste-app, /_next, …)",
      );
    },
  );

  it("reads an unset site password and cron secret as null", () => {
    vi.stubEnv("SITE_PASSWORD", "");
    vi.stubEnv("CRON_SECRET", "");
    expect(appConfig.password()).toBeNull();
    expect(appConfig.cronSecret()).toBeNull();
    vi.stubEnv("SITE_PASSWORD", "open sesame");
    vi.stubEnv("CRON_SECRET", "c".repeat(32));
    expect(appConfig.password()).toBe("open sesame");
    expect(appConfig.cronSecret()).toBe("c".repeat(32));
  });

  it("refuses a cron secret shorter than 32 characters", () => {
    vi.stubEnv("CRON_SECRET", "c".repeat(31));
    expect(() => appConfig.cronSecret()).toThrow("CRON_SECRET must be at least 32 characters");
  });

  it("logs info and up as JSON lines unless told otherwise", () => {
    vi.stubEnv("LOG_LEVEL", "");
    vi.stubEnv("LOG_FORMAT", "");
    vi.stubEnv("OTEL_SERVICE_NAME", "");
    expect(appConfig.log()).toEqual({ level: "info", format: "json", serviceName: "copypaste" });
    vi.stubEnv("LOG_LEVEL", "debug");
    vi.stubEnv("LOG_FORMAT", "pretty");
    vi.stubEnv("OTEL_SERVICE_NAME", "copypaste-docker");
    expect(appConfig.log()).toEqual({
      level: "debug",
      format: "pretty",
      serviceName: "copypaste-docker",
    });
    vi.stubEnv("LOG_LEVEL", "verbose");
    vi.stubEnv("LOG_FORMAT", "text");
    expect(() => appConfig.log()).toThrow(
      "LOG_LEVEL must be one of debug, info, warn, error; LOG_FORMAT must be one of json, pretty",
    );
  });

  it("puts the site at its URL, refusing one that isn't", () => {
    vi.stubEnv("SITE_URL", "https://paste.example.org");
    expect(appConfig.site.url().href).toBe("https://paste.example.org/");
    vi.stubEnv("SITE_URL", "paste.example.org");
    expect(() => appConfig.site.url()).toThrow("SITE_URL must be a URL");
    vi.stubEnv("SITE_URL", "");
    expect(() => appConfig.site.url()).toThrow("Missing SITE_URL");
  });

  it("names the deployment, else none", () => {
    vi.stubEnv("NEXT_DEPLOYMENT_ID", "");
    expect(appConfig.site.deploymentId()).toBeNull();
    vi.stubEnv("NEXT_DEPLOYMENT_ID", "3d03d09");
    expect(appConfig.site.deploymentId()).toBe("3d03d09");
  });
});

describe("the settings read at build", () => {
  const BUILT_FROM = [
    "COPYPASTE_BASE_PATH",
    "SITE_URL",
    "NEXT_DEPLOYMENT_ID",
    "ABUSE_CONTACT_EMAIL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_REALTIME_DRIVER",
    "NEXT_PUBLIC_REALTIME_URL",
    "NEXT_PUBLIC_STUN_URLS",
    "SITE_NAME",
    "DEFAULT_LANGUAGE",
  ];

  function stubBuild() {
    vi.stubEnv("COPYPASTE_BASE_PATH", "/paste");
    vi.stubEnv("SITE_NAME", "Acme Paste");
    vi.stubEnv("DEFAULT_LANGUAGE", "vi");
    vi.stubEnv("SITE_URL", "https://paste.example.org");
    vi.stubEnv("NEXT_DEPLOYMENT_ID", "3d03d09");
    vi.stubEnv("ABUSE_CONTACT_EMAIL", "abuse@paste.example.org");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_key");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "wss://realtime.example.com");
    vi.stubEnv("NEXT_PUBLIC_STUN_URLS", "stun:stun.example.com:3478");
    vi.stubEnv("SITE_PASSWORD", "open sesame");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service");
    vi.stubEnv("REALTIME_SERVER_SECRET", "s".repeat(32));
  }

  it("writes into the server's code the settings read at build alone, never a secret", () => {
    stubBuild();
    const { defineServer } = appConfig.writtenAtBuild();
    expect(Object.keys(defineServer)).toEqual([definedAs(BUILD_VARIABLE)]);
    const json = defineServer[definedAs(BUILD_VARIABLE)] ?? "";
    expect(Object.keys(JSON.parse(json) as object).sort()).toEqual([
      "basePath",
      "liveSync.copypaste.url",
      "liveSync.driver",
      "liveSync.stunUrls",
      "site.abuseEmail",
      "site.brand.dark",
      "site.brand.light",
      "site.deploymentId",
      "site.language",
      "site.legal.privacy",
      "site.legal.terms",
      "site.name",
      "site.url",
      "supabase.publishableKey",
      "supabase.url",
    ]);
    for (const secret of ["open sesame", "service", "s".repeat(32)]) {
      expect(json).not.toContain(secret);
    }
  });

  it("writes into the browser's code the base path and the language alone", () => {
    stubBuild();
    const { define } = appConfig.writtenAtBuild();
    expect(define).toStrictEqual({
      [definedAs(PUBLIC_BUILD_VARIABLE)]: JSON.stringify({
        basePath: { value: "/paste", label: "COPYPASTE_BASE_PATH" },
        "site.language": { value: "vi", label: "DEFAULT_LANGUAGE" },
      }),
    });
  });

  it("gives a browser's code the base path written in, and none of the server's settings", () => {
    stubBuild();
    const defines = appConfig.writtenAtBuild();
    // A browser reads no environment: only what the bundler wrote into its code.
    for (const name of BUILT_FROM) vi.stubEnv(name, "");
    stubWritten(defines, "browser");
    expect(appConfig.basePath()).toBe("/paste");
    expect(appConfig.defaultLocale()).toBe("vi");
    expect(appConfig.clientConfig()).toStrictEqual({ basePath: "/paste", defaultLocale: "vi" });
    stubWritten(defines, "server");
    expect(appConfig.clientConfig()).toMatchObject({ supabaseUrl: "https://x.supabase.co" });
  });

  it("reads them as written, whatever the environment says after the build", () => {
    stubBuild();
    stubWritten(appConfig.writtenAtBuild());
    vi.stubEnv("COPYPASTE_BASE_PATH", "/other");
    vi.stubEnv("SITE_URL", "https://other.example");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "wss://other.example");
    vi.stubEnv("ABUSE_CONTACT_EMAIL", "other@example.org");
    expect(appConfig.basePath()).toBe("/paste");
    expect(appConfig.site.url().href).toBe("https://paste.example.org/");
    expect(appConfig.clientConfig().abuseEmail).toBe("abuse@paste.example.org");
    expect(appConfig.clientConfig().realtimeUrl).toBe("wss://realtime.example.com");
    vi.stubEnv("SITE_PASSWORD", "changed");
    expect(appConfig.password()).toBe("changed");
  });

  it("gives the server what the build wrote, so it announces through the page's transport", () => {
    stubBuild();
    stubWritten(appConfig.writtenAtBuild());
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://other.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "supabase");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "wss://other.example");
    vi.stubEnv("DB_DRIVER", "");
    expect(appConfig.db()).toMatchObject({ url: "https://x.supabase.co/rest/v1" });
    expect(appConfig.liveSync.realtime()).toEqual({
      driver: "copypaste",
      httpOrigin: "https://realtime.example.com",
      serverSecret: "s".repeat(32),
    });
  });

  it("says a setting the build wrote in unset was not set at build, though set now", () => {
    stubBuild();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    stubWritten(appConfig.writtenAtBuild());
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("DB_DRIVER", "");
    expect(() => appConfig.db()).toThrow(
      /^NEXT_PUBLIC_SUPABASE_URL was not set when the app was built$/,
    );
  });

  it("names a setting written in by its variable, as it named it at build", () => {
    stubBuild();
    vi.stubEnv("SITE_URL", "not a url");
    expect(() => appConfig.writtenAtBuild()).toThrow("SITE_URL must be a URL");
    vi.stubEnv("COPYPASTE_BASE_PATH", "/api");
    expect(() => appConfig.writtenAtBuild()).toThrow(/^COPYPASTE_BASE_PATH can't start/);
  });
});

describe("a config without a driver's settings", () => {
  const bare = defineCopypasteConfig({
    ...HOST_SOURCES,
    supabase: undefined,
    db: { driver: fixed("postgres") },
    storage: { driver: fixed("s3") },
    liveSync: { ...HOST_SOURCES.liveSync, driver: fixed("copypaste"), copypaste: undefined },
  });

  it.each([
    ["postgres", () => bare.db()],
    ["s3", () => bare.storage()],
    ["s3", () => bare.fileOrigins()],
    ["copypaste", () => bare.liveSync.realtime()],
  ])("refuses the %s driver, saying its settings are missing", (driver, read) => {
    expect(read).toThrow(`No ${driver} settings in the app's config`);
    expect(read).toThrow(LoggableError);
  });

  it.each([
    ["no PostgREST settings, the Supabase project's", undefined, "https://x.supabase.co/rest/v1"],
    [
      "no API key setting, none",
      { url: fixed("https://api.example.com"), token: fixed("jwt") },
      "https://api.example.com",
    ],
  ])("calls, when the host names %s", (_, postgrest, url) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "service");
    const config = defineCopypasteConfig({
      ...HOST_SOURCES,
      db: { driver: fixed("postgrest"), ...(postgrest ? { postgrest } : {}) },
    });
    expect(config.db()).toMatchObject({ url, apiKey: postgrest ? null : "service" });
  });

  it("pools as by default when the host names no pool settings", () => {
    const urlOnly = defineCopypasteConfig({
      ...HOST_SOURCES,
      db: { driver: fixed("postgres"), postgres: { url: fixed("postgres://db/copypaste") } },
    });
    expect(urlOnly.db()).toEqual({
      driver: "postgres",
      url: "postgres://db/copypaste",
      poolMax: 10,
      pooler: "session",
    });
  });

  it("announces at the browsers' origin when the host names no internal one", () => {
    const noInternal = defineCopypasteConfig({
      ...HOST_SOURCES,
      liveSync: {
        ...HOST_SOURCES.liveSync,
        driver: fixed("copypaste"),
        copypaste: {
          url: fixed("wss://realtime.example.com"),
          serverSecret: fixed("s".repeat(32)),
        },
      },
    });
    expect(noInternal.liveSync.realtime()).toMatchObject({
      httpOrigin: "https://realtime.example.com",
    });
  });

  it("refuses S3, saying its settings are missing", () => {
    const noS3 = defineCopypasteConfig({ ...HOST_SOURCES, storage: { driver: fixed("s3") } });
    expect(() => noS3.storage()).toThrow("No s3 settings in the app's config");
  });

  it("refuses Supabase, saying its settings are missing", () => {
    const noSupabase = defineCopypasteConfig({ ...HOST_SOURCES, supabase: undefined });
    vi.stubEnv("DB_DRIVER", "");
    expect(() => noSupabase.db()).toThrow("No Supabase settings in the app's config");
    expect(noSupabase.clientConfig()).toStrictEqual({ basePath: "" });
  });

  it("names a value it sets itself by the setting's key", () => {
    const fixedPath = defineCopypasteConfig({ ...HOST_SOURCES, basePath: fixed("paste") });
    expect(() => fixedPath.basePath()).toThrow(
      "basePath must be a path such as /paste: a slash first, none last",
    );
  });
});
