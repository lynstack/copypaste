import {
  designTokens,
  PRIMARY_HOVER,
  PRIMARY_TINTS,
  TEXT_ON,
  TINTED_SURFACES,
} from "@copypaste/ui/testing";
import { describe, expect, it, vi } from "vitest";
import {
  BRAND_MIN_CONTRAST,
  PRIMARY_HOVER as BRAND_HOVER,
  PRIMARY_TEXT_SURFACES,
  PRIMARY_TINTS as BRAND_TINTS,
  readBrand,
  TINTED_SURFACES as BRAND_TINTED,
} from "./brand-settings.ts";
import { env, fixed } from "./source.ts";

describe("the surfaces a brand color is drawn on as text", () => {
  it("lay the primary color as the design tokens' test does", () => {
    expect([...BRAND_TINTS]).toEqual(PRIMARY_TINTS);
    expect([...BRAND_TINTED]).toEqual(TINTED_SURFACES);
    expect(BRAND_HOVER).toBe(PRIMARY_HOVER);
  });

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
      dark: { primary: dark, primaryForeground: "oklch(0.222 0.016 256)" },
    });
  });
});

describe("readBrand", () => {
  it("is empty for a site that brands no theme", () => {
    expect(readBrand(undefined)).toEqual({});
    expect(readBrand({ light: fixed(""), dark: fixed("") })).toEqual({});
  });

  it.each([
    ["light", "#006b55", "oklch(1 0 0)"],
    ["light", "oklch(0.45 0.08 175)", "oklch(1 0 0)"],
    ["dark", "#5fceb3", "oklch(0.222 0.016 256)"],
    ["dark", "oklch(0.78 0.11 175)", "oklch(0.222 0.016 256)"],
  ] as const)("takes %s's color %s, with the text that reads best on it", (theme, color, text) => {
    expect(readBrand({ [theme]: fixed(color) })).toEqual({
      [theme]: { primary: color, primaryForeground: text },
    });
  });

  it.each([
    [
      "light",
      "#f5c518",
      "reads 1.4:1 on the light theme's background, where text needs 4.5:1: pick a darker color",
    ],
    [
      "light",
      "#767676",
      "reads 4.1:1 on the light theme's background, where text needs 4.5:1: pick a darker color",
    ],
    [
      "light",
      "#6d6d6d",
      "reads 4.3:1 on the light theme's secondary, where text needs 4.5:1: pick a darker color",
    ],
    [
      "dark",
      "#00785f",
      "reads 3.1:1 on the dark theme's background, where text needs 4.5:1: pick a lighter color",
    ],
    [
      "light",
      "#00785f",
      "reads 4.3:1 on itself at 10% over the light theme's background, where text needs 4.5:1: pick a darker color",
    ],
    [
      "light",
      "oklch(0.5 0.12 175)",
      "is outside the colors every screen shows (sRGB): lower its chroma, or write it in hex",
    ],
    [
      "light",
      "oklch(1.2.3 0 0)",
      "must be a color in hex, e.g. #006b55, or in OKLCH, e.g. oklch(0.45 0.08 175)",
    ],
    [
      "light",
      "oklch(0.45 0.08 175 / 50%)",
      "must be a color in hex, e.g. #006b55, or in OKLCH, e.g. oklch(0.45 0.08 175)",
    ],
    ["dark", "red", "must be a color in hex, e.g. #006b55, or in OKLCH, e.g. oklch(0.45 0.08 175)"],
    [
      "light",
      "#00785f;}body{display:none}",
      "must be a color in hex, e.g. #006b55, or in OKLCH, e.g. oklch(0.45 0.08 175)",
    ],
  ] as const)("refuses %s's color %s, saying why", (theme, color, why) => {
    vi.stubEnv("BRAND_COLOR", color);
    expect(() => readBrand({ [theme]: env("BRAND_COLOR") })).toThrow(`BRAND_COLOR ${why}`);
  });

  it("asks text in the brand color for the contrast WCAG asks of body text", () => {
    expect(BRAND_MIN_CONTRAST).toBe(4.5);
  });
});
