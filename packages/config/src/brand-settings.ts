import type { BrandTokens, Theme } from "@copypaste/ui/brand";
import { contrast, isColor } from "@copypaste/ui/color";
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
 * theme's background. A color that reads on the one as text holds it as text in turn, so a brand
 * color that reads on its theme's surfaces holds text at `BRAND_MIN_CONTRAST` too.
 */
const TEXT_ON_BRAND = [PRIMARY_TEXT_SURFACES.light.card, PRIMARY_TEXT_SURFACES.dark.background];

/** The text color that reads best on `color`. */
const textOn = (color: string): string =>
  TEXT_ON_BRAND.reduce((best, text) =>
    contrast(text, color) > contrast(best, color) ? text : best,
  );

/** A ratio as people read it, rounded down: 4.49 is "4.4:1", short of 4.5. */
const ratioText = (ratio: number) => `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`;

/** Why `color` can't be `theme`'s brand color: the first surface it doesn't read on, else null. */
function unreadableOn(color: string, theme: Theme): string | null {
  for (const [surface, value] of Object.entries(PRIMARY_TEXT_SURFACES[theme])) {
    const ratio = contrast(color, value);
    if (ratio < BRAND_MIN_CONTRAST) {
      const fix = theme === "light" ? "darker" : "lighter";
      return `reads ${ratioText(ratio)} on the ${theme} theme's ${surface}, where text in it needs ${ratioText(BRAND_MIN_CONTRAST)}: pick a ${fix} color`;
    }
  }
  return null;
}

/** `theme`'s brand color: written in hex or OKLCH, and reading as text on each of its surfaces. */
const BrandColor = (theme: Theme) =>
  v.pipe(
    v.string(),
    v.check(isColor, "must be a color in hex, e.g. #0a7d64, or in OKLCH, e.g. oklch(0.5 0.12 175)"),
    v.rawCheck(({ dataset, addIssue }) => {
      // The check before it already refused a value that isn't a color.
      if (!dataset.typed || !isColor(dataset.value)) return;
      const problem = unreadableOn(dataset.value, theme);
      if (problem !== null) addIssue({ message: problem });
    }),
  );

/**
 * The brand `sources` set: each theme's color with the text that reads best on it, a theme they
 * leave unset left out. Throws for a color that isn't one, or that reads under
 * `BRAND_MIN_CONTRAST` on a surface its theme draws it on as text.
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
