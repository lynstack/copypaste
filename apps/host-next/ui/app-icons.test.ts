import { readFileSync } from "node:fs";
import { pngSize } from "@copypaste/next/testing";
import { describe, expect, it } from "vitest";

/** Width × height of the PNG at `path`. */
const pngSizeAt = (path: string) => pngSize(readFileSync(path));

// The manifest's icons are @copypaste/next's (app-files.test.ts); the root's are this host's.
describe("app icons", () => {
  it("gives iOS a 180 px home-screen icon", () => {
    expect(pngSizeAt("app/apple-icon.png")).toBe("180x180");
  });
});
