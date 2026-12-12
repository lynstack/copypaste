import type { BrandTokens, Theme } from "@copypaste/ui/brand";
import { contrast, inSrgbGamut, isColor, over } from "@copypaste/ui/color";
import * as v from "valibot";
import { optional, readSettings } from "./read-settings.ts";
import { UNSET, type Source } from "./source.ts";

/** Where each theme's brand color comes from; unset, the theme keeps the app's. */
export type BrandSources = Partial<Record<Theme, Source>>;

/** Text drawn in the primary color needs this much contrast with each surface it is drawn on. */
export const BRAND_MIN_CONTRAST = 4.5;

/**
 * The surfaces the primary color is drawn on as text, in each theme (`TEXT_ON` in
 * `@copypaste/ui/testing`): the values of its `styles.css`, which a test keeps equal, so a brand
 * color is checked when the site builds.
 */
export const PRIMARY_TEXT_SURFACES = {
  light: {
    background: "oklch(0.984 0.002 280)",
    card: "oklch(1 0 0)",
    secondary: "oklch(0.962 0.004 280)",
  },
  dark: {
    background: "oklch(0.17 0.006 280)",
    card: "oklch(0.205 0.006 280)",
    secondary: "oklch(0.255 0.006 280)",
  },
} as const satisfies Record<Theme, Record<string, string>>;

/**
 * The text a brand color holds, whichever reads best on it: the light theme's card and the dark
 * theme's background. A color that reads on the one as text holds it as text in turn.
 */
const TEXT_ON_BRAND = [PRIMARY_TEXT_SURFACES.light.card, PRIMARY_TEXT_SURFACES.dark.background];

/** The text color that reads best on `color`. */
const textOn = (color: string): string =>
  TEXT_ON_BRAND.reduce((best, text) =>
    contrast(text, color) > contrast(best, color) ? text : best,
  );

/** A ratio as people read it, rounded down: 4.49 is "4.4:1", short of 4.5. */
const ratioText = (ratio: number) => `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`;

/**
 * How opaque the primary color is laid under primary text (`bg-primary/10`, `/15`), and under its
 * own text as a button is hovered (`hover:bg-primary/90`): `PRIMARY_TINTS` and `PRIMARY_HOVER` in
 * `@copypaste/ui/testing`, which a test keeps equal.
 */
export const PRIMARY_TINTS = [0.1, 0.15] as const;
export const PRIMARY_HOVER = 0.9;

const percent = (alpha: number) => `${Math.round(alpha * 100)}%`;

/** Each pair a brand color must hold apart in `theme`: text and what it is drawn on, named. */
function pairs(color: string, theme: Theme): { text: string; on: string; where: string }[] {
  const surfaces = Object.entries(PRIMARY_TEXT_SURFACES[theme]);
  return [
    ...surfaces.map(([surface, value]) => ({
      text: color,
      on: value,
      where: `reads %s on the ${theme} theme's ${surface}`,
    })),
    ...surfaces.flatMap(([surface, value]) =>
      PRIMARY_TINTS.map((alpha) => ({
        text: color,
        on: over(color, alpha, value),
        where: `reads %s on itself at ${percent(alpha)} over the ${theme} theme's ${surface}`,
      })),
    ),
    ...surfaces.map(([surface, value]) => ({
      text: textOn(color),
      on: over(color, PRIMARY_HOVER, value),
      where: `holds its text at %s once hovered, at ${percent(PRIMARY_HOVER)} over the ${theme} theme's ${surface}`,
    })),
  ];
}

/**
 * Why `color` can't be `theme`'s brand color: outside sRGB, or the first pair it draws under
 * `BRAND_MIN_CONTRAST`; null when it can be.
 */
function brandProblem(color: string, theme: Theme): string | null {
  if (!inSrgbGamut(color)) {
    return "is outside the colors every screen shows (sRGB): lower its chroma, or write it in hex";
  }
  for (const { text, on, where } of pairs(color, theme)) {
    const ratio = contrast(text, on);
    if (ratio < BRAND_MIN_CONTRAST) {
      const fix = theme === "light" ? "darker" : "lighter";
      const need = ratioText(BRAND_MIN_CONTRAST);
      return `${where.replace("%s", ratioText(ratio))}, where text needs ${need}: pick a ${fix} color`;
    }
  }
  return null;
}

/**
 * `theme`'s brand color: written in hex or OKLCH, in sRGB, and reading as text on each surface and
 * tint it is drawn on.
 */
const BrandColor = (theme: Theme) =>
  v.pipe(
    v.string(),
    v.check(
      isColor,
      "must be a color in hex, e.g. #006b55, or in OKLCH, e.g. oklch(0.45 0.08 175)",
    ),
    v.rawCheck(({ dataset, addIssue }) => {
      // The check before it already refused a value that isn't a color.
      if (!dataset.typed || !isColor(dataset.value)) return;
      const problem = brandProblem(dataset.value, theme);
      if (problem !== null) addIssue({ message: problem });
    }),
  );

/**
 * The brand `sources` set: each theme's color with the text that reads best on it, a theme they
 * leave unset left out. Throws for a color that isn't one, that sRGB can't show, or that reads
 * under `BRAND_MIN_CONTRAST` where its theme draws it (`brandProblem`).
 */
export function readBrand(sources: BrandSources | undefined): BrandTokens {
  const { light, dark } = readSettings({
    light: optional(sources?.light ?? UNSET, BrandColor("light")),
    dark: optional(sources?.dark ?? UNSET, BrandColor("dark")),
  });
  const withText = (primary: string) => ({ primary, primaryForeground: textOn(primary) });
  return {
    ...(light === null ? {} : { light: withText(light) }),
    ...(dark === null ? {} : { dark: withText(dark) }),
  };
}
