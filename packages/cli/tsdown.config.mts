import path from "node:path";
import { builtInLicenses, ES_MODULES_FIRST } from "@copypaste/tsdown-config";
import { defineConfig } from "tsdown";

// What Node runs as it is: the workspace's private packages (@copypaste/*) built in, with every
// npm package they use that isn't one of the CLI's own `dependencies` (BUILT_IN_NPM's among them).
export default defineConfig({
  entry: { copypaste: "src/main.mts" },
  format: "esm",
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  dts: false,
  deps: { alwaysBundle: [/^@copypaste\//] },
  inputOptions: ES_MODULES_FIRST,
  copy: builtInLicenses(path.join(import.meta.dirname, "../realtime"), "dist/vendor"),
  // React's "use client" in the shared client code marks it for a page; Node needs no such mark.
  suppressWarnings: [/module level directive "use client"/],
});
