import type { DbDriver } from "@copypaste/db/driver";
import { LoggableError } from "@copypaste/logger/exception";
import { copypasteRealtimeServer } from "@copypaste/realtime/copypaste/server";
import { supabaseRealtimeServer } from "@copypaste/realtime/supabase/server";
import { createS3Driver } from "@copypaste/storage/s3";
import { signUrl } from "@copypaste/storage/sigv4";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineCopypasteConfig } from "./copypaste-config.ts";
import { createDrivers, serverDeps, type InstalledDrivers } from "./drivers.ts";
import { env, fixed } from "./source.ts";
import { HOST_SOURCES } from "../test/host-sources.ts";
import { testKey } from "../test/signing-key.ts";

/** The drivers each loaded, by name, and the settings each database was made with. */
const loaded: string[] = [];
const dbSettingsMade: unknown[] = [];

/** A database driver whose every call returns its name, standing for its client's calls. */
const fakeDb = (name: string) => async () => {
  loaded.push(`db:${name}`);
  return (settings: unknown): DbDriver => {
    dbSettingsMade.push(settings);
    return { call: async () => name };
  };
};

/** The real S3 driver, recording each load under `name`. */
const recordedS3 = (name: string) => async () => {
  loaded.push(`storage:${name}`);
  return createS3Driver;
};

/**
 * A host installing every driver: fake databases, and the real file store and realtime drivers
 * on `fetch`.
 */
const EVERY_DRIVER: InstalledDrivers = {
  db: { postgrest: fakeDb("postgrest"), postgres: fakeDb("postgres") },
  storage: { s3: recordedS3("s3") },
  realtime: {
    supabase: async () => {
      loaded.push("realtime:supabase");
      return supabaseRealtimeServer;
    },
    copypaste: async () => {
      loaded.push("realtime:copypaste");
      return copypasteRealtimeServer;
    },
  },
};

const appConfig = defineCopypasteConfig(HOST_SOURCES);
const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
// Made afresh for each test, so no earlier test's database or key is kept in it.
let drivers = createDrivers(appConfig, EVERY_DRIVER);
beforeEach(() => {
  drivers = createDrivers(appConfig, EVERY_DRIVER);
  loaded.length = 0;
  dbSettingsMade.length = 0;
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});

/** The file store the settings choose of `from`'s, which a test that asks for it names. */
function fileStore(from = drivers) {
  const store = from.storage();
  if (store === null) throw new Error("The settings name no file store");
  return store;
}

/** An R2 bucket, set as S3 settings the way docs/file-storage.md says. */
function stubR2Env() {
  vi.stubEnv("STORAGE_DRIVER", "s3");
  vi.stubEnv("S3_ENDPOINT", "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
  vi.stubEnv("S3_REGION", "auto");
  vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
  vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
  vi.stubEnv("S3_BUCKET", "files");
  vi.stubEnv("S3_PUBLIC_URL", "");
}

function stubS3Env() {
  vi.stubEnv("S3_ENDPOINT", "https://s3.eu-test-1.example.test");
  vi.stubEnv("S3_REGION", "eu-test-1");
  vi.stubEnv("S3_BUCKET", "files");
  vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
  vi.stubEnv("S3_FORCE_PATH_STYLE", "");
  vi.stubEnv("S3_PUBLIC_URL", "");
}

describe("storage", () => {
  it("is S3 when named, R2's bucket in the path of the account's host", async () => {
    stubR2Env();
    const url = new URL(await fileStore().downloadUrl("clip/file", 300));
    expect(url.origin).toBe("https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/files/clip/file");
    expect(url.searchParams.get("X-Amz-Credential")).toMatch(/^key-id\/\d{8}\/auto\/s3\//);
    expect(fileStore().browserOrigins()).toEqual([
      "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    ]);
  });

  it("signs R2 uploads for the account's host with the bucket in the path, region auto", async () => {
    stubR2Env();
    vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
    try {
      const upload = await fileStore().directUpload("clip/a file", 1234, 900);
      expect(upload.url).toBe(
        signUrl({
          method: "PUT",
          host: "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
          path: "/files/clip/a%20file",
          region: "auto",
          accessKeyId: "key-id",
          secretAccessKey: "secret",
          expiresInSeconds: 900,
          now: new Date("2026-01-01T00:00:00Z"),
          headers: { "content-length": "1234" },
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends R2 links through the proxy host when one is set", async () => {
    stubR2Env();
    vi.stubEnv("S3_PUBLIC_URL", "files.example.test");
    expect(new URL((await fileStore().directUpload("k", 5, 60)).url).host).toBe(
      "files.example.test",
    );
    expect(fileStore().browserOrigins()).toEqual(["https://files.example.test"]);
  });

  it("is any S3-compatible store when named s3", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    stubS3Env();
    const url = new URL(await fileStore().downloadUrl("clip/file", 300));
    expect(url.origin).toBe("https://files.s3.eu-test-1.example.test");
    expect(url.searchParams.get("X-Amz-Credential")).toMatch(/\/eu-test-1\/s3\//);

    vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
    expect(new URL(await fileStore().downloadUrl("clip/file", 300)).pathname).toBe(
      "/files/clip/file",
    );
  });

  it("names the drivers there are when given another", () => {
    vi.stubEnv("STORAGE_DRIVER", "dropbox");
    expect(() => drivers.storage()).toThrow("STORAGE_DRIVER must be one of s3, none");
    vi.stubEnv("STORAGE_DRIVER", "toString");
    expect(() => drivers.storage()).toThrow("STORAGE_DRIVER must be one of s3, none");
  });

  it.each([
    ["R2", stubR2Env],
    ["another S3 store", stubS3Env],
  ])("loads the s3 driver alone for %s, at its first call, once per store", async (_, stub) => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    stub();
    const store = fileStore();
    expect(store.browserOrigins()).toHaveLength(1);
    expect(loaded).toEqual([]);
    await store.downloadUrl("clip/file", 300);
    await store.directUpload("clip/file", 5, 60);
    expect(loaded).toEqual(["storage:s3"]);
  });

  it("points the browser where the driver's links go, from the settings alone", async () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    stubS3Env();
    const store = fileStore();
    expect(store.browserOrigins()).toEqual(["https://files.s3.eu-test-1.example.test"]);
    expect(loaded).toEqual([]);
    expect(new URL(await store.downloadUrl("clip/file", 300)).origin).toBe(
      "https://files.s3.eu-test-1.example.test",
    );
  });

  it("refuses a store the host doesn't install, naming none when it installs none", () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    stubS3Env();
    const none = createDrivers(appConfig, { ...EVERY_DRIVER, storage: {} });
    expect(() => none.storage()).toThrow(
      "STORAGE_DRIVER is s3, which this host doesn't install (none)",
    );
    expect(loaded).toEqual([]);
  });

  it("fails each call to a store whose module can't load, deleting none of its keys", async () => {
    stubR2Env();
    const failing = async () => {
      throw new Error("module not found");
    };
    const store = fileStore(
      createDrivers(appConfig, { ...EVERY_DRIVER, storage: { s3: failing } }),
    );
    expect(store.browserOrigins()).toEqual([
      "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    ]);
    await expect(store.downloadUrl("k", 60)).rejects.toThrow("module not found");
    await expect(store.directUpload("k", 1, 60)).rejects.toThrow("module not found");
    await expect(store.objectSize("k")).rejects.toThrow("module not found");
    await expect(store.copyObject("k", "l")).rejects.toThrow("module not found");
    await expect(store.deleteObjects(["a", "b"])).resolves.toEqual(["a", "b"]);
  });

  it("deletes through the loaded driver, resolving with the keys it couldn't delete", async () => {
    stubR2Env();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(fileStore().deleteObjects(["a"])).resolves.toEqual(["a"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(new Response("<DeleteResult/>", { status: 200 }));
    await expect(fileStore().deleteObjects(["a"])).resolves.toEqual([]);
  });

  it("names the settings a driver is missing", () => {
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_BUCKET", "");
    expect(() => drivers.storage()).toThrow(/Missing S3_/);
  });
});

function stubSupabaseEnv() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "service");
}

describe("db", () => {
  it("refuses a driver no entry has, naming those there are", () => {
    vi.stubEnv("DB_DRIVER", "mysql");
    expect(() => drivers.db()).toThrow("DB_DRIVER must be one of postgrest, postgres");
  });

  it.each([
    ["postgrest", stubSupabaseEnv, "Missing NEXT_PUBLIC_SUPABASE_URL"],
    [
      "postgres",
      () => vi.stubEnv("DATABASE_URL", "postgres://db/copypaste"),
      "Missing DATABASE_URL",
    ],
  ])("makes the %s driver once from its settings, refused without them", (name, stub, missing) => {
    vi.stubEnv("DB_DRIVER", name);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("DATABASE_URL", "");
    expect(() => drivers.db()).toThrow(missing);
    stub();
    const made = drivers.db();
    expect(drivers.db()).toBe(made);
  });

  it.each([
    [
      "postgrest",
      stubSupabaseEnv,
      { url: "https://example.supabase.co/rest/v1", token: null, apiKey: "service" },
    ],
    [
      "postgres",
      () => vi.stubEnv("DATABASE_URL", "postgres://db/copypaste"),
      { url: "postgres://db/copypaste" },
    ],
  ])("loads the %s driver alone, at its first call", async (name, stub, settings) => {
    vi.stubEnv("DB_DRIVER", name);
    stub();
    const db = drivers.db();
    expect(loaded).toEqual([]);
    await expect(db.call("count_due_storage_objects", {})).resolves.toBe(name);
    await expect(db.call("count_due_storage_objects", {})).resolves.toBe(name);
    expect(loaded).toEqual([`db:${name}`]);
    expect(dbSettingsMade).toEqual([expect.objectContaining(settings)]);
  });

  it.each([
    [
      { postgres: fakeDb("postgres") },
      "DB_DRIVER is postgrest, which this host doesn't install (postgres)",
    ],
    [{}, "DB_DRIVER is postgrest, which this host doesn't install (none)"],
  ])("refuses a driver the host doesn't install, naming those it does: %#", (db, message) => {
    vi.stubEnv("DB_DRIVER", "postgrest");
    stubSupabaseEnv();
    const postgresOnly = createDrivers(appConfig, { ...EVERY_DRIVER, db });
    expect(() => postgresOnly.db()).toThrow(message);
    expect(loaded).toEqual([]);
  });
});

describe("a driver the host doesn't install, its setting renamed or set in the config file", () => {
  const renamed = defineCopypasteConfig({
    ...HOST_SOURCES,
    db: { ...HOST_SOURCES.db, driver: env("PASTE_DB") },
    storage: { ...HOST_SOURCES.storage, driver: fixed("s3") },
    liveSync: { ...HOST_SOURCES.liveSync, driver: env("PASTE_REALTIME") },
  });
  const installsNone = createDrivers(renamed, { db: {}, storage: {}, realtime: {} });

  it.each([
    ["database", () => installsNone.db(), "PASTE_DB is postgres"],
    ["file store", () => installsNone.storage(), "storage.driver is s3"],
    ["realtime server", () => installsNone.realtime(), "PASTE_REALTIME is supabase"],
  ])("names the %s's setting as the host names it", (_, make, named) => {
    vi.stubEnv("PASTE_DB", "postgres");
    vi.stubEnv("DATABASE_URL", "postgres://db/copypaste");
    vi.stubEnv("PASTE_REALTIME", "supabase");
    stubSupabaseEnv();
    stubS3Env();
    expect(make).toThrow(`${named}, which this host doesn't install (none)`);
    expect(make).toThrow(LoggableError);
  });
});

describe("the realtime driver", () => {
  // No driver is the default: a host that runs live sync names its own.
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "supabase");
  });

  it("is Supabase's, refused without its settings", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_key");
    expect(() => drivers.realtime()).toThrow("Missing NEXT_PUBLIC_SUPABASE_URL");
  });

  it("loads Supabase's driver alone, at its first broadcast", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://one.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_key");
    const realtime = drivers.realtime();
    expect(loaded).toEqual([]);
    await realtime.broadcast("clip-events-abc", "saved", {});
    expect(loaded).toEqual(["realtime:supabase"]);
  });

  it("refuses a realtime server the host doesn't install, naming those it does", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://one.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_key");
    const copypasteOnly = createDrivers(appConfig, {
      ...EVERY_DRIVER,
      realtime: { copypaste: async () => copypasteRealtimeServer },
    });
    expect(() => copypasteOnly.realtime()).toThrow(
      "NEXT_PUBLIC_REALTIME_DRIVER is supabase, which this host doesn't install (copypaste)",
    );
  });

  it("reads its settings on each call", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_key");
    for (const url of ["https://one.supabase.co", "https://two.supabase.co"]) {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
      await drivers.realtime().broadcast("clip-events-abc", "saved", {});
    }
    expect(fetchMock.mock.calls.map(([called]) => new URL(String(called)).origin)).toEqual([
      "https://one.supabase.co",
      "https://two.supabase.co",
    ]);
  });
});

describe("the realtime driver on NEXT_PUBLIC_REALTIME_DRIVER=copypaste", () => {
  it("posts to our realtime server, over http(s) at the origin browsers reach by websocket", async () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "wss://realtime.example.co");
    vi.stubEnv("REALTIME_SERVER_SECRET", "s".repeat(32));
    await drivers.realtime().broadcast("clip-events-abc", "saved", {});
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://realtime.example.co/broadcast");
    expect(loaded).toEqual(["realtime:copypaste"]);
  });

  it("is refused without its secret", () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "copypaste");
    vi.stubEnv("NEXT_PUBLIC_REALTIME_URL", "ws://localhost:27101");
    vi.stubEnv("REALTIME_SERVER_SECRET", "");
    expect(() => drivers.realtime()).toThrow("Missing REALTIME_SERVER_SECRET");
  });

  it("is refused for a driver name with none", () => {
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "pusher");
    expect(() => drivers.realtime()).toThrow(
      "NEXT_PUBLIC_REALTIME_DRIVER must be one of supabase, copypaste, none",
    );
  });
});

describe("the signing key", () => {
  it("reads the key once, keeping it for every later grant", () => {
    vi.stubEnv("REALTIME_SIGNING_KEY", JSON.stringify(testKey()));
    const first = drivers.signingKey();
    vi.stubEnv("REALTIME_SIGNING_KEY", JSON.stringify({ ...testKey(), kid: "other" }));
    expect(drivers.signingKey()).toBe(first);
  });

  it("rejects a key without a kid", () => {
    vi.stubEnv("REALTIME_SIGNING_KEY", JSON.stringify({ ...testKey(), kid: undefined }));
    expect(() => drivers.signingKey()).toThrow(/kid/);
  });
});

describe("the API's dependencies on the settings", () => {
  it("gives no file store for a host that names no driver, or says it runs without", () => {
    const deps = serverDeps(appConfig, drivers);
    vi.stubEnv("STORAGE_DRIVER", "none");
    expect(deps.storage()).toBeNull();
    vi.stubEnv("STORAGE_DRIVER", "");
    expect(deps.storage()).toBeNull();
    vi.stubEnv("STORAGE_DRIVER", "s3");
    // Named, with a setting missing: it throws, rather than passing for none.
    vi.stubEnv("S3_BUCKET", "");
    expect(() => deps.storage()).toThrow(/Missing S3_/);
    stubR2Env();
    expect(deps.storage()?.browserOrigins()).toEqual([
      "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    ]);
  });

  it("leaves live sync off for a host that names no driver, or says it runs without", () => {
    const deps = serverDeps(appConfig, drivers);
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "none");
    expect(deps.liveSync()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "");
    expect(deps.liveSync()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "supabase");
    // On with its secrets unset: it throws where one is read, rather than passing for off.
    vi.stubEnv("REALTIME_SIGNING_KEY", "");
    vi.stubEnv("REALTIME_TOPIC_SECRET", "");
    expect(() => deps.liveSync()?.topicSecret()).toThrow("Missing REALTIME_TOPIC_SECRET");
    vi.stubEnv("REALTIME_TOPIC_SECRET", "t".repeat(32));
    expect(deps.liveSync()?.topicSecret()).toBe("t".repeat(32));
    expect(deps.liveSync()?.driver).toBe(drivers.realtime);
    expect(deps.liveSync()?.signingKey).toBe(drivers.signingKey);
  });

  it("reads each setting when asked, not when made", () => {
    const deps = serverDeps(appConfig, drivers);
    vi.stubEnv("CRON_SECRET", "");
    expect(deps.cronSecret()).toBeNull();
    vi.stubEnv("CRON_SECRET", "c".repeat(32));
    expect(deps.cronSecret()).toBe("c".repeat(32));
    expect(deps.db).toBe(drivers.db);
    expect(deps.storage).toBe(drivers.storage);
  });
});
