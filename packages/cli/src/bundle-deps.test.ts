import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { HEAVY_TEST_TIMEOUT_MS, patchedDependencies } from "@copypaste/vitest-config";
import { build } from "tsdown";
import { afterAll, beforeAll, expect, it } from "vitest";

const PACKAGE = path.join(import.meta.dirname, "..");

/** The npm package a bare import specifier names: `@scope/name` or `name`, any subpath dropped. */
const packageOf = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

type Chunks = Awaited<ReturnType<typeof buildChunks>>;

/** The CLI's chunks, built into `outDir`. */
async function buildChunks(outDir: string) {
  const handle = await build({
    config: path.join(PACKAGE, "tsdown.config.mts"),
    cwd: PACKAGE,
    outDir,
    logLevel: "silent",
  });
  return handle.bundles.flatMap((b) => b.chunks.flatMap((c) => ("imports" in c ? [c] : [])));
}

// One build for the file: its tests only read the chunks, and a build takes seconds.
let outDir: string;
let chunks: Chunks;
beforeAll(async () => {
  outDir = mkdtempSync(path.join(tmpdir(), "copypaste-cli-build-"));
  chunks = await buildChunks(outDir);
}, HEAVY_TEST_TIMEOUT_MS);
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

// knip reads the CLI's sources, not its build, which the @copypaste code and BUILT_IN_NPM are
// built into; this checks every dependency against the build instead.
it("depends at run time on exactly the npm packages its build leaves outside", () => {
  const chunkNames = new Set(chunks.map((c) => c.fileName));
  const outside = new Set(
    chunks
      .flatMap((chunk) => [...chunk.imports, ...chunk.dynamicImports])
      .filter((specifier) => !chunkNames.has(specifier))
      .filter((specifier) => !specifier.startsWith("node:") && !builtinModules.includes(specifier))
      .map(packageOf),
  );
  const { dependencies } = JSON.parse(readFileSync(path.join(PACKAGE, "package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  expect([...outside].sort()).toEqual(Object.keys(dependencies).sort());
});

// A patch applies in this workspace alone: one installed from npm would run unpatched.
it.each(patchedDependencies())("builds in $name from its patched copy", (patched) => {
  const modules = chunks
    .flatMap((chunk) => chunk.moduleIds)
    .filter((id) => id.includes(`/node_modules/${patched.name}/`));
  // pnpm's store folder: `@scope+name@version_patch_hash=…`, any version for a patch naming none.
  const storeFolder = `/${patched.name.replace("/", "+")}@${patched.version ?? ""}`;
  const isPatchedCopy = (id: string) => id.includes(storeFolder) && id.includes("_patch_hash=");
  expect(modules).not.toEqual([]);
  expect(modules.filter((id) => !isPatchedCopy(id))).toEqual([]);
});
