import { ES_MODULES_FIRST } from "@copypaste/tsdown-config";
import { defineConfig } from "tsdown";

// What Node runs as it is: the workspace's private packages (@copypaste/*) built in.
export default defineConfig({
  // The CLI alone: the subpaths package.json exports are this workspace's, never published.
  entry: { "create-copypaste": "src/main.mts" },
  format: "esm",
  platform: "node",
  target: "node26",
  outDir: "dist",
  clean: true,
  dts: false,
  deps: { alwaysBundle: [/^@copypaste\//] },
  inputOptions: ES_MODULES_FIRST,
});
