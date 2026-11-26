import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { manifest, PACKAGES, packageNames, PROGRAMS } from "./workspace-packages";

/**
 * Libraries an app may hold one copy of, and why: a package of ours takes each as a peer, so the
 * host's copy is the one it runs on, never one of its own beside it.
 */
const SINGLE_COPIES: Record<string, string> = {
  // Two would each keep their own request scope, and `connection()` and `after()` find none.
  next: "its request scope",
  react: "its hooks' dispatcher",
  "react-dom": "its hooks' dispatcher",
  // Yjs warns, and a doc of one copy fails the other's `instanceof`.
  yjs: "its types' identity",
  // An extension or a state of one copy is foreign to the other's editor.
  "@codemirror/state": "its extensions' identity",
  "@codemirror/view": "its extensions' identity",
  "@ark-ui/react": "its components' contexts",
  tailwindcss: "the one stylesheet it builds",
  // A second copy holds no tracer provider: spans of ours would go nowhere the host's SDK sends.
  "@opentelemetry/api": "its registered tracer provider",
};

const libraries = packageNames.filter((name) => !PROGRAMS.includes(name));

const resolved = (folder: string, library: string) =>
  realpathSync(createRequire(path.join(folder, "package.json")).resolve(library));

describe.each(Object.entries(SINGLE_COPIES))("%s, one copy for %s", (library) => {
  const users = libraries.filter((name) => manifest(name).peerDependencies?.[library]);

  it("is a peer of every package of ours that uses it, never a dependency", () => {
    const depending = libraries.filter((name) => manifest(name).dependencies?.[library]);
    expect(depending).toEqual([]);
  });

  it.runIf(users.length > 0)("resolves to the app's own copy from each package", () => {
    const app = path.join(import.meta.dirname, "..");
    for (const name of users) {
      expect(resolved(path.join(PACKAGES, name), library)).toBe(resolved(app, library));
    }
  });
});
