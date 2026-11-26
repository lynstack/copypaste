import path from "node:path";
import { BUILT_IN_NPM, builtInLicenses, ES_MODULES_FIRST } from "@copypaste/tsdown-config";
import babel from "@rolldown/plugin-babel";
import { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "tsdown";

const compiler = reactCompilerPreset();

const VENDOR = "vendor";
const STORE_PATH = /^(?:.*\/)?node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?/;

// A built-in npm package's modules go to vendor/<its name>/: npm never packs a folder named
// node_modules, and pnpm's store path changes with each patch.
const fileName = ({ name }: { name: string }) => `${name.replace(STORE_PATH, `${VENDOR}/`)}.mjs`;

// Each module of the private packages (@copypaste/*) built into dist/ at its own path, so a
// "use client" stays at the top of its file and a file read beside a module is copied beside it.
export default defineConfig({
  entry: "src/**/*.ts",
  unbundle: true,
  platform: "node",
  // A host's Next.js leaves its node_modules uncompiled: the React Compiler runs here instead, on
  // "use client" modules alone, since a server component's React has no hooks for the compiled
  // code to call. Babel parses TypeScript in .ts and .tsx only, where every component and hook is.
  plugins: [
    babel({
      include: /\.tsx?$/,
      presets: [
        { ...compiler, rolldown: { ...compiler.rolldown, filter: { code: /^"use client";/ } } },
      ],
    }),
  ],
  // Rolldown warns a "use client" may be lost in a bundle; unbundled, each stays atop its file.
  suppressWarnings: [/module level directive "use client"/],
  // The private packages are built in, and of npm's only BUILT_IN_NPM: each other one they import
  // is a dependency or a peer of this one, or the build fails.
  deps: { onlyBundle: BUILT_IN_NPM },
  inputOptions: ES_MODULES_FIRST,
  outputOptions: { entryFileNames: fileName, chunkFileNames: fileName },
  tsconfig: "tsconfig.build.json",
  dts: { tsc: { eager: true } },
  copy: [
    // Where the built @copypaste/db/migrations finds them: beside its src/, as in the workspace.
    { from: "../db/migrations/*.sql", to: "dist/packages/db/migrations" },
    { from: "../ui/styles.css", to: "dist/ui" },
    { from: "styles/published.css", rename: "styles.css" },
    ...builtInLicenses(path.join(import.meta.dirname, "../realtime"), `dist/${VENDOR}`),
  ],
  exports: {
    devExports: true,
    customExports: (exports, { isPublish }) => ({
      ...exports,
      "./styles.css": isPublish ? "./dist/styles.css" : "./styles/workspace.css",
    }),
  },
});
