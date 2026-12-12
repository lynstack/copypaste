import { globSync } from "node:fs";
import { PRIMARY_HOVER, PRIMARY_TINTS, primaryOpacitiesIn } from "@copypaste/ui/testing";
import { describe, expect, it } from "vitest";

describe("the primary color laid under text", () => {
  it("is laid only at the opacities the tokens and a brand color are checked at", () => {
    const files = globSync("src/**/*.{ts,tsx}").filter((file) => !/\.test\.tsx?$/.test(file));
    const checked = [...PRIMARY_TINTS, PRIMARY_HOVER];
    for (const opacity of primaryOpacitiesIn(files)) expect(checked).toContain(opacity);
  });
});
