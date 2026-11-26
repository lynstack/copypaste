import type { PackageManager } from "@copypaste/config/variables";
import { PINNED_PNPM } from "./host-packages.ts";

/**
 * How each package manager installs a project, runs one of its scripts, runs the latest
 * generator, and pins itself in package.json's packageManager (npm pins none).
 */
export const PACKAGE_MANAGER_USE: Record<
  PackageManager,
  { install: string; run: (script: string) => string; create: string; pinned: string | null }
> = {
  npm: {
    install: "npm install",
    run: (script) => `npm run ${script}`,
    create: "npm create @lynstack/copypaste@latest",
    pinned: null,
  },
  pnpm: {
    install: "pnpm install",
    run: (script) => `pnpm ${script}`,
    create: "pnpm create @lynstack/copypaste@latest",
    pinned: PINNED_PNPM,
  },
};
