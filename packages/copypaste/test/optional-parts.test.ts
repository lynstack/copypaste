import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { HEAVY_TEST_TIMEOUT_MS } from "@copypaste/vitest-config";
import { build } from "tsdown";
import { afterAll, beforeAll, expect, it } from "vitest";

const PACKAGE = path.join(import.meta.dirname, "..");
const PACKAGES = path.join(PACKAGE, "..");

/**
 * The code of each part a host may leave out, and the only subpaths that reach it: a host that
 * imports no subpath of a part installs and loads none of it. By its npm packages (optional
 * peers, or built into vendor/), and by its own modules, which a driver with no npm package
 * (copypaste's) has alone. A framework is such a part: a host on another imports none of its
 * subpaths.
 */
const OPTIONAL_CODE: Record<string, string[]> = {
  next: ["next/analytics", "next/api", "next/error", "next/layout", "next/proxy", "next/routes"],
  // /host/instrumentation wraps the exporter a host hands it, importing sdk-trace's types alone.
  "@opentelemetry/sdk-trace": ["host/tracing"],
  "@opentelemetry/context-async-hooks": ["host/tracing"],
  "@opentelemetry/core": ["host/tracing"],
  "@opentelemetry/exporter-trace-otlp-proto": ["host/tracing"],
  "@opentelemetry/resources": ["host/tracing"],
  "@supabase/postgrest-js": ["db/postgrest"],
  // /db/migrations takes the caller's postgres.js client: it imports its types alone.
  postgres: ["db/postgres"],
  "@supabase/realtime-js": ["realtime/supabase/client"],
  "db/src/postgrest-driver.ts": ["db/postgrest"],
  "db/src/connect-postgres.ts": ["db/postgres"],
  "realtime/src/supabase/client.ts": ["realtime/supabase/client"],
  "realtime/src/supabase/server.ts": ["realtime/supabase/server"],
  "realtime/src/copypaste/client.ts": ["realtime/copypaste/client"],
  "realtime/src/copypaste/server.ts": ["realtime/copypaste/server"],
  "storage/src/s3-driver.ts": ["storage/s3"],
};

/** The npm package a bare import specifier, or a module built in from npm, names. */
function packageOf(specifier: string): string {
  const fromNpm = specifier.split("/node_modules/").at(-1) ?? specifier;
  return fromNpm
    .split("/")
    .slice(0, fromNpm.startsWith("@") ? 2 : 1)
    .join("/");
}

type Chunks = Awaited<ReturnType<typeof buildChunks>>;

/** The package's chunks, built without declarations into `outDir`. */
async function buildChunks(outDir: string) {
  const handle = await build({
    config: path.join(PACKAGE, "tsdown.config.ts"),
    cwd: PACKAGE,
    outDir,
    dts: false,
    // Neither the manifest nor dist/ is touched: the build writes only to outDir.
    exports: false,
    copy: [],
    logLevel: "silent",
  });
  return handle.bundles.flatMap((b) => b.chunks.flatMap((c) => ("imports" in c ? [c] : [])));
}

// One build for the file: its tests only read the chunks, and a build takes seconds.
let outDir: string;
let chunks: Chunks;
beforeAll(async () => {
  outDir = mkdtempSync(path.join(tmpdir(), "copypaste-build-"));
  chunks = await buildChunks(outDir);
}, HEAVY_TEST_TIMEOUT_MS);
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

it("builds in every private package it imports, which npm has no copy of", () => {
  const fileNames = new Set(chunks.map((chunk) => chunk.fileName));
  const leftOut = chunks.flatMap((chunk) =>
    [...chunk.imports, ...chunk.dynamicImports]
      .filter((imported) => !fileNames.has(imported) && imported.startsWith("@copypaste/"))
      .map((imported) => `${chunk.fileName} imports ${imported}`),
  );
  expect(leftOut).toEqual([]);
});

it("reaches each optional part's code from that part's subpaths alone", () => {
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const { exports } = JSON.parse(readFileSync(path.join(PACKAGE, "package.json"), "utf8")) as {
    exports: Record<string, string>;
  };
  // Each module's subpath; a file's (package.json, styles.css) holds no code.
  const subpaths = Object.keys(exports)
    .map((subpath) => subpath.slice("./".length))
    .filter((subpath) => !/\.\w+$/.test(subpath));
  expect(subpaths).toContain("db/postgrest");

  /** Every npm package and private module `subpath`'s module reaches, imported or built in. */
  function reached(subpath: string): Set<string> {
    const packages = new Set<string>();
    const seen = new Set<string>();
    const queue = [`${subpath}.mjs`];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      const chunk = byFile.get(file);
      if (!chunk || seen.has(file)) continue;
      seen.add(file);
      for (const id of chunk.moduleIds) {
        packages.add(id.includes("/node_modules/") ? packageOf(id) : path.relative(PACKAGES, id));
      }
      for (const imported of [...chunk.imports, ...chunk.dynamicImports]) {
        if (byFile.has(imported)) queue.push(imported);
        else if (!imported.startsWith("node:")) packages.add(packageOf(imported));
      }
    }
    return packages;
  }

  const reaching = Object.fromEntries(
    Object.keys(OPTIONAL_CODE).map((name) => [
      name,
      subpaths.filter((subpath) => reached(subpath).has(name)).sort(),
    ]),
  );
  expect(reaching).toEqual(OPTIONAL_CODE);
});

// A peer marked optional that the table above doesn't name could be reached from any subpath.
it("marks optional exactly the peers whose subpaths the table names", () => {
  const manifest = JSON.parse(readFileSync(path.join(PACKAGE, "package.json"), "utf8")) as {
    peerDependencies: Record<string, string>;
    peerDependenciesMeta: Record<string, { optional: boolean }>;
  };
  const optional = Object.entries(manifest.peerDependenciesMeta)
    .filter(([, meta]) => meta.optional)
    .map(([name]) => name);
  const tabledPeers = Object.keys(OPTIONAL_CODE).filter((name) =>
    Object.hasOwn(manifest.peerDependencies, name),
  );
  expect(optional.sort()).toEqual(tabledPeers.sort());
  expect(optional).toContain("next");
});
