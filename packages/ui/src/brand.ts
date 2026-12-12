// A site's brand color in place of the primary token: the primary color, the text on it, and the
// focus ring, in each theme a site brands. Every other token stays.
import { isColor } from "./color.ts";

export type Theme = "light" | "dark";

/** The primary color and the text drawn on it, for each theme a site brands. */
export type BrandTokens = Partial<Record<Theme, { primary: string; primaryForeground: string }>>;

/**
 * The style that puts `tokens` in place of the primary color, the text on it and the focus ring;
 * empty for a site that brands no theme. Its rules outrank `styles.css`'s wherever the page loads
 * it. Throws for a value that isn't a color in hex or OKLCH, which a style must never hold.
 */
export function brandStyle(tokens: BrandTokens): string {
  const rule = (selector: string, theme: Theme) => {
    const colors = tokens[theme];
    if (colors === undefined) return "";
    const { primary, primaryForeground } = colors;
    if (!isColor(primary) || !isColor(primaryForeground)) {
      throw new Error(`A brand color of the ${theme} theme isn't a color in hex or OKLCH`);
    }
    return `${selector}{--primary:${primary};--primary-foreground:${primaryForeground};--ring:${primary}}`;
  };
  // Each outranks styles.css's `:root` and `.dark`, and holds in its own theme alone.
  return rule(":root:root:not(.dark)", "light") + rule(":root:root.dark", "dark");
}
