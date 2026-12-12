import { describe, expect, it } from "vitest";
import { brandStyle } from "./brand.ts";

describe("brandStyle", () => {
  it("sets the primary color, the text on it and the focus ring in each theme branded", () => {
    expect(
      brandStyle({
        light: { primary: "#00785f", primaryForeground: "oklch(1 0 0)" },
        dark: { primary: "#5fceb3", primaryForeground: "oklch(0.17 0.006 280)" },
      }),
    ).toBe(
      ":root:root{--primary:#00785f;--primary-foreground:oklch(1 0 0);--ring:#00785f}" +
        ":root:root.dark{--primary:#5fceb3;--primary-foreground:oklch(0.17 0.006 280);--ring:#5fceb3}",
    );
  });

  it("leaves a theme the site doesn't brand to the app's tokens", () => {
    expect(brandStyle({})).toBe("");
    expect(brandStyle({ dark: { primary: "#5fceb3", primaryForeground: "#000000" } })).toBe(
      ":root:root.dark{--primary:#5fceb3;--primary-foreground:#000000;--ring:#5fceb3}",
    );
  });

  it.each([
    [{ light: { primary: "#000000;}body{display:none", primaryForeground: "#ffffff" } }, "light"],
    [{ dark: { primary: "#000000", primaryForeground: "red" } }, "dark"],
  ])("refuses to write a value that isn't a color into the style (%j)", (tokens, theme) => {
    expect(() => brandStyle(tokens)).toThrow(
      `A brand color of the ${theme} theme isn't a color in hex or OKLCH`,
    );
  });
});
