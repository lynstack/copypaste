import { vi } from "vitest";
import { definedAs, type BuildDefines } from "../src/at-build.ts";

/**
 * Stubs the variables `defines` writes in, as the bundle of `bundle` reads them: the server's
 * gets both `define` and `defineServer`, the browser's `define` alone.
 */
export function stubBuild(defines: BuildDefines, bundle: "server" | "browser" = "server"): void {
  const written =
    bundle === "server" ? { ...defines.define, ...defines.defineServer } : defines.define;
  for (const [expression, value] of Object.entries(written)) {
    vi.stubEnv(expression.slice(definedAs("").length), value);
  }
}
