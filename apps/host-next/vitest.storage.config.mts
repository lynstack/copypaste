import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// `pnpm test:storage`: the storage driver contract against the real store that STORAGE_DRIVER
// and its settings name, read from the environment or .env.local / .env as `pnpm dev` does.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": new URL("./test/server-only.ts", import.meta.url).pathname },
  },
  test: {
    environment: "node",
    include: ["server/**/*.contract.ts"],
    testTimeout: 30_000,
  },
});
