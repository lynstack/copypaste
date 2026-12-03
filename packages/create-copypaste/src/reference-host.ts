// @lynstack/create-copypaste/reference-host, this workspace's alone (never published): the
// reference host, apps/host-next, which `pnpm generate:host` writes and its own test compares.
import { EVERY_DRIVER } from "./combinations.ts";
import { createHost } from "./create.ts";
import { planOfHost } from "./host-folder.ts";
import type { HostPlan } from "./plan.ts";
import type { StandaloneSpec, WorkspaceSpec } from "./selection.ts";
import { writeHost } from "./write-host.ts";

/**
 * The reference host: every driver, so it runs on either local stack, in this workspace, with the
 * scripts and tools its own tests need.
 */
export const REFERENCE_HOST: WorkspaceSpec = {
  placement: "workspace",
  selection: EVERY_DRIVER.selection,
  package: {
    license: "MIT",
    author: { name: "Tim Phan", email: "timphan.dev@gmail.com" },
    repository: {
      type: "git",
      url: "git+https://github.com/lynstack/copypaste.git",
      directory: "apps/host-next",
    },
    scripts: {
      lint: "eslint --max-warnings=0",
      test: "vitest run",
      "test:watch": "vitest",
      "test:coverage": "vitest run --coverage",
      "test:e2e": "playwright test",
      "test:storage": "vitest run --config vitest.storage.config.mts",
      check: "pnpm lint && pnpm typecheck && pnpm test:coverage",
    },
    devDependencies: {
      "@copypaste/core": "workspace:*",
      "@copypaste/e2e": "workspace:*",
      "@copypaste/eslint-config": "workspace:*",
      "@copypaste/logger": "workspace:*",
      "@copypaste/next": "workspace:*",
      "@copypaste/react": "workspace:*",
      "@copypaste/server": "workspace:*",
      "@copypaste/ui": "workspace:*",
      "@copypaste/vitest-config": "workspace:*",
      "@lynstack/create-copypaste": "workspace:*",
      "@playwright/test": "^1.65.1",
      "@testing-library/dom": "^10.4.2",
      "@testing-library/react": "^16.3.3",
      "@vitejs/plugin-react": "^6.3.0",
      "@vitest/coverage-v8": "catalog:",
      eslint: "catalog:",
      "eslint-config-next": "16.5.0",
      "eslint-plugin-jsx-a11y": "^6.10.2",
      jsdom: "^31.0.1",
      vitest: "catalog:",
    },
  },
};

/** Every file of the reference host in `folder`, a folder of this workspace. */
export const planOfReferenceHost = (folder: string): HostPlan => planOfHost(folder, REFERENCE_HOST);

/**
 * Writes each file of the reference host in `folder` that differs from what is there, writing
 * over an edit (its test refuses one), and returns their paths. Leaves the host's own files.
 */
export const writeReferenceHost = (folder: string): string[] =>
  writeHost(folder, planOfReferenceHost(folder));

/**
 * The reference host's choices as a project of its own in `folder`, a new or empty folder,
 * installed with npm, on `@lynstack/copypaste` at `copypaste` (a packed tarball's `file:` path):
 * what the end-to-end suites run as a host outside the workspace.
 */
export function createStandaloneReference(folder: string, copypaste: string): void {
  const host: StandaloneSpec = {
    placement: "standalone",
    selection: REFERENCE_HOST.selection,
    packageManager: EVERY_DRIVER.packageManager,
  };
  createHost(folder, host, copypaste);
}
