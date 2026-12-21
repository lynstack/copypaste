import type { DbDriverName, StorageDriverName } from "@copypaste/config/define";
import type { RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import type { Framework, Runtime } from "./selection.ts";

/**
 * The pnpm a standalone host installed with it pins (its `packageManager`), which its image
 * installs: the workspace's own (host-packages.test.ts compares).
 */
export const PINNED_PNPM = "pnpm@12.30.1";

/** The package a host mounts, which the generator's own version goes with. */
export const PUBLISHED_PACKAGE = "@lynstack/copypaste";

/**
 * Each npm package a host may install, and the version it gets. A version the workspace's catalog
 * also holds is the catalog's (host-packages.test.ts); apps/host-next takes those by `catalog:`.
 */
export const HOST_PACKAGE_VERSIONS = {
  "@ark-ui/react": "5.40.3",
  "@codemirror/state": "6.7.6",
  "@codemirror/view": "6.44.3",
  "@opentelemetry/api": "1.10.0",
  "@opentelemetry/context-async-hooks": "3.2.0",
  "@opentelemetry/core": "3.2.0",
  "@opentelemetry/exporter-trace-otlp-proto": "0.303.0",
  "@opentelemetry/resources": "3.2.0",
  "@opentelemetry/sdk-trace": "3.2.0",
  "@supabase/postgrest-js": "2.120.1",
  "@tailwindcss/turbopack": "4.3.5",
  "@types/node": "^26.6.12",
  "@types/react": "^19.3.4",
  "@types/react-dom": "^19.3.0",
  "@vercel/analytics": "2.0.1",
  "@vercel/speed-insights": "2.1.1",
  "babel-plugin-react-compiler": "^1.0.0",
  next: "16.5.3",
  postgres: "4.3.0",
  react: "19.3.1",
  "react-dom": "19.3.1",
  "server-only": "^0.0.1",
  tailwindcss: "4.3.5",
  typescript: "^6.0.3",
  yjs: "13.6.33",
} as const;

export type HostPackage = keyof typeof HOST_PACKAGE_VERSIONS | typeof PUBLISHED_PACKAGE;

/** What one choice of an axis adds to a host's package.json. */
export type PackageNeeds = {
  dependencies?: readonly HostPackage[];
  devDependencies?: readonly HostPackage[];
  scripts?: Readonly<Record<string, string>>;
};

/** What each framework's host installs and runs, whatever else is chosen. */
export const FRAMEWORK_PACKAGES: Record<Framework, PackageNeeds> = {
  next: {
    dependencies: [
      // The app's peers, which the host holds the one copy of.
      PUBLISHED_PACKAGE,
      "@ark-ui/react",
      "@codemirror/state",
      "@codemirror/view",
      "next",
      "react",
      "react-dom",
      "yjs",
      // The tracing SDK instrumentation.ts starts (@lynstack/copypaste/host/tracing).
      "@opentelemetry/api",
      "@opentelemetry/context-async-hooks",
      "@opentelemetry/core",
      "@opentelemetry/exporter-trace-otlp-proto",
      "@opentelemetry/resources",
      "@opentelemetry/sdk-trace",
      // ui/vercel-observability.tsx, which renders nothing off Vercel.
      "@vercel/analytics",
      "@vercel/speed-insights",
      "server-only",
    ],
    // What `next build` runs with.
    devDependencies: [
      "@tailwindcss/turbopack",
      "@types/node",
      "@types/react",
      "@types/react-dom",
      "babel-plugin-react-compiler",
      "tailwindcss",
      "typescript",
    ],
    scripts: {
      dev: "next dev --port 27100",
      build: "next build",
      typecheck: "next typegen && tsc --noEmit",
      // scripts/db-migrate.mts, on any database: a Supabase project's or a plain Postgres's.
      "db:migrate":
        "node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/db-migrate.mts",
    },
  },
};

/** What each runtime adds: Vercel builds and serves the host itself. */
export const RUNTIME_PACKAGES: Record<Runtime, PackageNeeds> = {
  vercel: {},
  node: { scripts: { start: "node scripts/start-standalone.mts" } },
};

/** The client library each database driver loads, an optional peer of the published package. */
export const DB_PACKAGES: Record<DbDriverName, PackageNeeds> = {
  postgrest: { dependencies: ["@supabase/postgrest-js"] },
  postgres: { dependencies: ["postgres"] },
};

/** What each file store's driver adds: the S3 one ships inside the published package. */
export const STORAGE_PACKAGES: Record<StorageDriverName, PackageNeeds> = { s3: {} };

/** What each realtime driver adds: both ship inside the published package. */
export const REALTIME_PACKAGES: Record<RealtimeDriverName, PackageNeeds> = {
  supabase: {},
  copypaste: {},
};
