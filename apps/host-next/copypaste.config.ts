// Every setting of the app, and the environment variable each comes from (docs/configuration.md;
// .env.example says what each holds). No path aliases and no "server-only": next.config.ts loads
// this file, and so does the global error page, in the browser, with the base path read at build.
import {
  defineCopypasteConfig,
  env,
  firstSet,
  fixed,
  optional,
  readSettings,
  TEXT,
} from "@lynstack/copypaste/config/define";

const config = defineCopypasteConfig({
  basePath: env("COPYPASTE_BASE_PATH"),
  site: {
    name: env("SITE_NAME"),
    language: env("DEFAULT_LANGUAGE"),
    brand: { light: env("BRAND_COLOR_LIGHT"), dark: env("BRAND_COLOR_DARK") },
    url: firstSet(
      env("SITE_URL"),
      // Set by Vercel on every build: the project's production domain, e.g. "paste.example.com".
      env("VERCEL_PROJECT_PRODUCTION_URL", (host) => `https://${host}`),
      fixed("http://localhost:27100"),
    ),
    // VERCEL_DEPLOYMENT_ID is set by Vercel on every build and at run time, e.g. "dpl_2b7Yp…".
    deploymentId: firstSet(env("NEXT_DEPLOYMENT_ID"), env("VERCEL_DEPLOYMENT_ID")),
    abuseEmail: env("ABUSE_CONTACT_EMAIL"),
    legal: { privacy: env("PRIVACY_POLICY_URL"), terms: env("TERMS_URL") },
  },
  password: env("SITE_PASSWORD"),
  cronSecret: env("CRON_SECRET"),
  log: {
    level: env("LOG_LEVEL"),
    format: env("LOG_FORMAT"),
    serviceName: env("OTEL_SERVICE_NAME"),
  },
  // OpenTelemetry's own variables, as its SDKs read them; the exporter reads its headers itself.
  tracing: {
    endpoint: env("OTEL_EXPORTER_OTLP_ENDPOINT"),
    tracesEndpoint: env("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"),
    disabled: env("OTEL_SDK_DISABLED"),
    sampler: env("OTEL_TRACES_SAMPLER"),
    samplerRatio: env("OTEL_TRACES_SAMPLER_ARG"),
  },
  limits: {
    maxTextKb: env("CLIP_MAX_TEXT_KB"),
    maxFileMb: env("CLIP_MAX_FILE_MB"),
    maxFiles: env("CLIP_MAX_FILES"),
    lifetimes: env("CLIP_LIFETIMES"),
    defaultLifetime: env("CLIP_DEFAULT_LIFETIME"),
    keptWhileUsedDays: env("CLIP_KEPT_WHILE_USED_DAYS"),
    fileLifetimeDays: env("CLIP_FILE_LIFETIME_DAYS"),
    maxLiveDevices: env("LIVE_SYNC_MAX_DEVICES"),
    maxReadLinks: env("CLIP_MAX_READ_LINKS"),
    maxWriteLinks: env("CLIP_MAX_WRITE_LINKS"),
    databaseSizeMb: env("DATABASE_SIZE_LIMIT_MB"),
    fileStorageMb: env("FILE_STORAGE_LIMIT_MB"),
    clientAddressHeader: env("CLIENT_ADDRESS_HEADER"),
    addressDailyFilesMb: env("ADDRESS_DAILY_FILES_MB"),
    addressDailyClipsMb: env("ADDRESS_DAILY_CLIPS_MB"),
    addressDailyRewritesMb: env("ADDRESS_DAILY_REWRITES_MB"),
    addressDailyReadsMb: env("ADDRESS_DAILY_READS_MB"),
    siteDailyReadsMb: env("SITE_DAILY_READS_MB"),
  },
  supabase: {
    url: env("NEXT_PUBLIC_SUPABASE_URL"),
    publishableKey: env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    secretKey: env("SUPABASE_SECRET_KEY"),
  },
  db: {
    driver: env("DB_DRIVER"),
    postgrest: {
      url: env("POSTGREST_URL"),
      token: env("POSTGREST_TOKEN"),
      apiKey: env("POSTGREST_API_KEY"),
    },
    postgres: {
      url: env("DATABASE_URL"),
      poolMax: env("DATABASE_POOL_MAX"),
      pooler: env("DATABASE_POOLER"),
    },
  },
  storage: {
    driver: env("STORAGE_DRIVER"),
    s3: {
      endpoint: env("S3_ENDPOINT"),
      region: env("S3_REGION"),
      bucket: env("S3_BUCKET"),
      accessKeyId: env("S3_ACCESS_KEY_ID"),
      secretAccessKey: env("S3_SECRET_ACCESS_KEY"),
      forcePathStyle: env("S3_FORCE_PATH_STYLE"),
      publicOrigin: env("S3_PUBLIC_URL"),
    },
  },
  liveSync: {
    driver: env("NEXT_PUBLIC_REALTIME_DRIVER"),
    signingKey: env("REALTIME_SIGNING_KEY"),
    topicSecret: env("REALTIME_TOPIC_SECRET"),
    copypaste: {
      url: env("NEXT_PUBLIC_REALTIME_URL"),
      serverSecret: env("REALTIME_SERVER_SECRET"),
      internalUrl: env("REALTIME_INTERNAL_URL"),
    },
    stunUrls: env("NEXT_PUBLIC_STUN_URLS"),
  },
});

export default config;

/** Vercel's build-time settings for its Analytics and Speed Insights scripts; each may be unset. */
export type VercelObservabilitySettings = { basePath?: string; configString?: string };

/** Vercel's Web Analytics and Speed Insights settings; null off Vercel, which serves neither. */
export function vercelObservabilitySettings(): VercelObservabilitySettings | null {
  const values = readSettings({
    // Set by Vercel to "1" on every build and at run time.
    vercel: optional(env("VERCEL"), TEXT),
    basePath: optional(env("NEXT_PUBLIC_VERCEL_OBSERVABILITY_BASEPATH"), TEXT),
    configString: optional(env("NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG"), TEXT),
  });
  if (values.vercel !== "1") return null;
  return {
    ...(values.basePath ? { basePath: values.basePath } : {}),
    ...(values.configString ? { configString: values.configString } : {}),
  };
}
