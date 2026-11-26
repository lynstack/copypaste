import { defineConfig } from "vitest/config";

// `pnpm test:db`: the schema against the local Supabase stack's database (`pnpm stack:up
// supabase`), for what PGlite can't show (integration/live-db.ts). The rest of the schema's
// tests run on PGlite in `pnpm test`. The database drivers' contract runs here too
// (src/db.integration.ts).
export default defineConfig({
  test: {
    environment: "node",
    include: ["integration/**/*.integration.ts", "src/**/*.integration.ts"],
    // One database: files that commit and lock rows run one after another.
    fileParallelism: false,
    sequence: { shuffle: true },
    testTimeout: 30_000,
  },
});
