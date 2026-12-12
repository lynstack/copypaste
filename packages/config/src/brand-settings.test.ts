import { designTokens, TEXT_ON } from "@copypaste/ui/testing";
import { describe, expect, it, vi } from "vitest";
import { BRAND_MIN_CONTRAST, PRIMARY_TEXT_SURFACES, readBrand } from "./brand-settings.ts";
import { env, fixed } from "./source.ts";

describe("the surfaces a brand color is drawn on as text", () => {
  it.each(["light", "dark"] as const)("are those primary text is drawn on (%s)", (theme) => {
    expect(Object.keys(PRIMARY_TEXT_SURFACES[theme])).toEqual(TEXT_ON.primary);
  });

  it.each(["light", "dark"] as const)("are the design tokens' (%s)", (theme) => {
    const tokens = designTokens()[theme];
    for (const [surface, value] of Object.entries(PRIMARY_TEXT_SURFACES[theme])) {
      expect(value, surface).toBe(tokens[surface]);
    }
  });

  it("hold the app's own primary colors", () => {
    const tokens = designTokens();
    const light = tokens.light.primary ?? "";
    const dark = tokens.dark.primary ?? "";
    expect(readBrand({ light: fixed(light), dark: fixed(dark) })).toEqual({
      light: { primary: light, primaryForeground: "oklch(1 0 0)" },
      dark: { primary: dark, primaryForeground: "oklch(0.17 0.006 280)" },
    });
  });
});

describe("readBrand", () => {
  it("is empty for a site that brands no theme", () => {
    expect(readBrand(undefined)).toEqual({});
    expect(readBrand({ light: fixed(""), dark: fixed("") })).toEqual({});
  });

  it.each([
    ["light", "#00785f", "oklch(1 0 0)"],
    ["light", "oklch(0.5 0.12 175)", "oklch(1 0 0)"],
    ["dark", "#5fceb3", "oklch(0.17 0.006 280)"],
    ["dark", "oklch(0.78 0.11 175)", "oklch(0.17 0.006 280)"],
  ] as const)("takes %s's color %s, with the text that reads best on it", (theme, color, text) => {
    expect(readBrand({ [theme]: fixed(color) })).toEqual({
      [theme]: { primary: color, primaryForeground: text },
    });
  });

  it.each([
    [
      "light",
      "#f5c518",
      "reads 1.5:1 on the light theme's background, where text in it needs 4.5:1: pick a darker color",
    ],
    [
      "light",
      "#767676",
      "reads 4.3:1 on the light theme's background, where text in it needs 4.5:1: pick a darker color",
    ],
    [
      "light",
      "#737373",
      "reads 4.2:1 on the light theme's secondary, where text in it needs 4.5:1: pick a darker color",
    ],
    [
      "dark",
      "#00785f",
      "reads 3.5:1 on the dark theme's background, where text in it needs 4.5:1: pick a lighter color",
    ],
    ["dark", "red", "must be a color in hex, e.g. #0a7d64, or in OKLCH, e.g. oklch(0.5 0.12 175)"],
    [
      "light",
      "#00785f;}body{display:none}",
      "must be a color in hex, e.g. #0a7d64, or in OKLCH, e.g. oklch(0.5 0.12 175)",
    ],
  ] as const)("refuses %s's color %s, saying why", (theme, color, why) => {
    vi.stubEnv("BRAND_COLOR", color);
    expect(() => readBrand({ [theme]: env("BRAND_COLOR") })).toThrow(`BRAND_COLOR ${why}`);
  });

  it("asks text in the brand color for the contrast WCAG asks of body text", () => {
    expect(BRAND_MIN_CONTRAST).toBe(4.5);
  });
});
