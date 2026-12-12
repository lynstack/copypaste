import { readFileSync } from "node:fs";
import path from "node:path";

export { contrast, sameColor } from "../color.ts";

type Theme = "light" | "dark";
type ThemeTokens = Record<Theme, Record<string, string>>;

/**
 * The `--name: value` custom properties of some CSS, by theme: dark ones follow the `.dark` rule or
 * the dark media query.
 */
export function themeTokens(css: string): ThemeTokens {
  const tokens = (part: string) =>
    Object.fromEntries([...part.matchAll(/--([a-z0-9-]+):\s*([^;}]+)/g)].map(([, k, v]) => [k, v]));
  const dark = css.search(/\.dark\s*\{|prefers-color-scheme/);
  return { light: tokens(css.slice(0, dark)), dark: tokens(css.slice(dark)) };
}

/** The design tokens, as this library's `styles.css` defines them in each theme. */
export function designTokens(): ThemeTokens {
  const css = readFileSync(path.join(import.meta.dirname, "../../styles.css"), "utf8");
  return themeTokens(css.split("@theme")[0] ?? "");
}

/**
 * Each text color, and the surfaces it is drawn on: what its contrast is checked against, a site's
 * brand color in place of the primary's too.
 */
export const TEXT_ON: Record<string, string[]> = {
  foreground: ["background", "card", "muted"],
  "muted-foreground": ["background", "card", "muted"],
  "card-foreground": ["card"],
  "popover-foreground": ["popover"],
  "secondary-foreground": ["secondary"],
  "accent-foreground": ["accent"],
  "primary-foreground": ["primary"],
  primary: ["background", "card", "secondary"],
  destructive: ["background", "card"],
  "destructive-foreground": ["destructive"],
  "warning-foreground": ["warning", "background", "card"],
  "success-foreground": ["success"],
};
