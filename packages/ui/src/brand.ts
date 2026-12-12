// A site's brand color in place of the primary token: the primary color, the text on it, and the
// focus ring, in each theme a site brands. Every other token stays.
import { isColor } from "./color.ts";

export type Theme = "light" | "dark";

/** The primary color and the text drawn on it, for each theme a site brands. */
export type BrandTokens = Partial<Record<Theme, { primary: string; primaryForeground: string }>>;

/** `theme`'s declarations of `tokens`, empty for a theme they leave out; throws for a non-color. */
function declarations(tokens: BrandTokens, theme: Theme): string {
  const colors = tokens[theme];
  if (colors === undefined) return "";
  const { primary, primaryForeground } = colors;
  if (!isColor(primary) || !isColor(primaryForeground)) {
    throw new Error(`A brand color of the ${theme} theme isn't a color in hex or OKLCH`);
  }
  return `--primary:${primary};--primary-foreground:${primaryForeground};--ring:${primary}`;
}

/** `css` under `selector`, or nothing for no declarations. */
const rule = (selector: string, css: string) => (css === "" ? "" : `${selector}{${css}}`);

/**
 * The style that puts `tokens` in place of the primary color, the text on it and the focus ring,
 * on a page whose theme is the document's `.dark` class; empty for a site that brands no theme.
 * Its rules outrank `styles.css`'s wherever the page loads it. Throws for a value that isn't a
 * color in hex or OKLCH, which a style must never hold.
 */
export function brandStyle(tokens: BrandTokens): string {
  // Each outranks styles.css's `:root` and `.dark`, and holds in its own theme alone.
  return (
    rule(":root:root:not(.dark)", declarations(tokens, "light")) +
    rule(":root:root.dark", declarations(tokens, "dark"))
  );
}

/**
 * The same as `brandStyle`, on a page that follows the system's theme by media query, as the
 * password page does; placed after that page's own tokens, which it outranks by order.
 */
export function brandStyleBySystem(tokens: BrandTokens): string {
  const light = rule(":root", declarations(tokens, "light"));
  const dark = rule(":root", declarations(tokens, "dark"));
  return (
    (light && `@media (prefers-color-scheme:light){${light}}`) +
    (dark && `@media (prefers-color-scheme:dark){${dark}}`)
  );
}
