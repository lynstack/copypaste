import { readFileSync } from "node:fs";
import { liveSyncSettings } from "@copypaste/client/live-sync-settings";
import { NO_LIVE_SYNC } from "@copypaste/protocol/realtime-drivers";
import { repoFile } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { ENV_SECTIONS, variablesOf, type HostChoices } from "./index.ts";
import { EVERY_CHOICE } from "../../test/every-choice.ts";
import { HOST_SOURCES } from "../../test/host-sources.ts";
import { testKey } from "../../test/signing-key.ts";
import { defineCopypasteConfig } from "../copypaste-config.ts";
import { NO_FILE_STORE } from "../storage-settings.ts";

/**
 * A value each variable may hold, filled in as a person following .env.example would: a value
 * for each it requires, and empty (its default) for each optional one.
 */
const FILLED: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_key",
  SUPABASE_SECRET_KEY: "sb_secret_key",
  REALTIME_SIGNING_KEY: JSON.stringify(testKey()),
  REALTIME_TOPIC_SECRET: "t".repeat(32),
  CRON_SECRET: "c".repeat(32),
  STORAGE_DRIVER: "",
  S3_ENDPOINT: "https://s3.example.com",
  S3_REGION: "auto",
  S3_BUCKET: "files",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_FORCE_PATH_STYLE: "",
  S3_PUBLIC_URL: "",
  SITE_NAME: "",
  DEFAULT_LANGUAGE: "",
  BRAND_COLOR_LIGHT: "",
  BRAND_COLOR_DARK: "",
  SITE_URL: "",
  COPYPASTE_BASE_PATH: "",
  ABUSE_CONTACT_EMAIL: "",
  PRIVACY_POLICY_URL: "",
  TERMS_URL: "",
  SITE_PASSWORD: "",
  CLIP_MAX_TEXT_KB: "",
  CLIP_MAX_FILE_MB: "",
  CLIP_MAX_FILES: "",
  CLIP_LIFETIMES: "",
  CLIP_DEFAULT_LIFETIME: "",
  CLIP_KEPT_WHILE_USED_DAYS: "",
  CLIP_FILE_LIFETIME_DAYS: "",
  LIVE_SYNC_MAX_DEVICES: "",
  CLIP_MAX_READ_LINKS: "",
  CLIP_MAX_WRITE_LINKS: "",
  DATABASE_SIZE_LIMIT_MB: "",
  FILE_STORAGE_LIMIT_MB: "",
  CLIENT_ADDRESS_HEADER: "",
  ADDRESS_DAILY_FILES_MB: "",
  ADDRESS_DAILY_CLIPS_MB: "",
  ADDRESS_DAILY_REWRITES_MB: "",
  ADDRESS_DAILY_READS_MB: "",
  SITE_DAILY_READS_MB: "",
  LOG_LEVEL: "",
  LOG_FORMAT: "",
  OTEL_SERVICE_NAME: "",
  OTEL_EXPORTER_OTLP_ENDPOINT: "",
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "",
  OTEL_SDK_DISABLED: "",
  OTEL_TRACES_SAMPLER: "",
  OTEL_TRACES_SAMPLER_ARG: "",
  NEXT_DEPLOYMENT_ID: "",
  DB_DRIVER: "",
  POSTGREST_URL: "",
  POSTGREST_TOKEN: "",
  POSTGREST_API_KEY: "",
  DATABASE_URL: "postgresql://postgres:password@db:5432/copypaste",
  DATABASE_POOL_MAX: "",
  DATABASE_POOLER: "",
  NEXT_PUBLIC_REALTIME_DRIVER: "",
  NEXT_PUBLIC_REALTIME_URL: "wss://realtime.example.com",
  REALTIME_SERVER_SECRET: "s".repeat(32),
  REALTIME_INTERNAL_URL: "",
  NEXT_PUBLIC_STUN_URLS: "stun:stun.example.com:3478",
};

const EVERY_NAME = ENV_SECTIONS.flatMap((section) => section.blocks.flat()).map((v) => v.name);

/**
 * Each run of a host of `choices`: each pair of the database and realtime drivers it installs,
 * the realtime one being no live sync for a host that installs none, on the storage driver its
 * .env.example names (no file store for a host that installs none).
 */
const runsOf = (choices: HostChoices) =>
  choices.db.flatMap((db) =>
    (choices.realtime.length > 0 ? choices.realtime : [NO_LIVE_SYNC]).map((realtime) => ({
      name: `${db} and ${realtime}, of ${JSON.stringify(choices)}`,
      choices,
      db,
      realtime,
    })),
  );

describe("a host's .env.example", () => {
  it("has a value to fill in for every variable of the registry", () => {
    expect(Object.keys(FILLED).sort()).toEqual([...EVERY_NAME].sort());
  });

  // A variable a driver requires but a host installing it isn't asked for fails it at run time.
  it.each(EVERY_CHOICE.flatMap(runsOf))(
    "asks for every setting a host runs on, filled in: $name",
    ({ choices, db, realtime }) => {
      const listed = new Set(variablesOf(choices).map((variable) => variable.name));
      for (const name of EVERY_NAME) vi.stubEnv(name, listed.has(name) ? FILLED[name] : undefined);
      const storage = choices.storage[0] ?? NO_FILE_STORE;
      vi.stubEnv("STORAGE_DRIVER", storage);
      vi.stubEnv("DB_DRIVER", db);
      vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", realtime);
      const config = defineCopypasteConfig(HOST_SOURCES);
      expect(config.db().driver).toBe(db);
      // A host without files reads none of a store's settings.
      expect(config.hasFileStore()).toBe(storage !== NO_FILE_STORE);
      if (storage !== NO_FILE_STORE) expect(config.storage().driver).toBe(storage);
      expect(config.cronSecret()).toBe(FILLED.CRON_SECRET);
      // What db:migrate reads, on any database.
      expect(config.postgresUrl()).toBe(FILLED.DATABASE_URL);
      if (realtime === NO_LIVE_SYNC) {
        // It runs without live sync, which reads none of live sync's settings.
        expect(config.liveSync.on()).toBe(false);
        expect(liveSyncSettings(config.clientConfig())).toBeNull();
        return;
      }
      expect(config.liveSync.on()).toBe(true);
      expect(config.liveSync.realtime().driver).toBe(realtime);
      expect(config.liveSync.signingJwk().kid).toBe("test-kid");
      expect(config.liveSync.topicSecret()).toBe(FILLED.REALTIME_TOPIC_SECRET);
      // And what the browser's transport reads, written into the page.
      expect(liveSyncSettings(config.clientConfig())?.driver).toBe(realtime);
    },
  );
});

/** The variables a config file's `env("…")` reads, in the order it reads them, Vercel's aside. */
const readIn = (text: string) =>
  [...text.matchAll(/env\("([A-Z0-9_]+)"/g)]
    .map((match) => match[1])
    .filter((name) => name !== undefined && !/^(NEXT_PUBLIC_)?VERCEL/.test(name));

describe("the sources the test reads settings by", () => {
  // Else a host whose template reads a setting by another variable breaks while this passes.
  it("are the variables a host's copypaste.config.ts reads, in its order", () => {
    const template = repoFile(
      "packages/create-copypaste/templates/framework/next/copypaste.config.ts",
    );
    const sources = readFileSync(new URL("../../test/host-sources.ts", import.meta.url), "utf8");
    expect(readIn(sources)).toEqual(readIn(template));
  });
});
