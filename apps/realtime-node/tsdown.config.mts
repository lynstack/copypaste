import { defineConfig } from "tsdown";

// One file Node runs as it is, every dependency built in, so the image holds Node and this file.
export default defineConfig({
  entry: { realtime: "src/main.mts" },
  format: "esm",
  platform: "node",
  target: "node26",
  outDir: "dist",
  clean: true,
  dts: false,
  deps: { alwaysBundle: [/./], onlyBundle: false },
});
