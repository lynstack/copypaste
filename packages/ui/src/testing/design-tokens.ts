import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";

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

/** The design tokens, as gom's teal theme, which `styles.css` takes, defines them. */
export function designTokens(): ThemeTokens {
  const binding = createRequire(import.meta.url).resolve("@lynstack/gom-react/themes/teal.css");
  const theme = createRequire(realpathSync(binding)).resolve("@lynstack/gom-core/themes/teal.css");
  return themeTokens(readFileSync(theme, "utf8").split("@theme")[0] ?? "");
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
  primary: ["background", "card", "popover", "secondary"],
  destructive: ["background", "card"],
  "destructive-foreground": ["destructive"],
  "warning-foreground": ["warning", "background", "card"],
  "success-foreground": ["success"],
};

/**
 * How opaque the primary color is laid under primary text (`bg-primary/10`, `/15`), over each of
 * `TINTED_SURFACES`; and under its own text as a button is hovered (`hover:bg-primary/90`), over
 * each surface primary text is drawn on (`TEXT_ON.primary`).
 */
export const PRIMARY_TINTS = [0.1, 0.15];
/** The surfaces a page is made of, as gom's: no tint is laid on a control's own fill. */
export const TINTED_SURFACES = ["background", "card", "popover"];
export const PRIMARY_HOVER = 0.9;

/** Each opacity `files` lay the primary color at (`bg-primary/10` is 0.1), once, in order. */
export function primaryOpacitiesIn(files: string[]): number[] {
  const found = files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/\bbg-primary\/(\d+)\b/g)].map(
      (m) => Number(m[1]) / 100,
    ),
  );
  return [...new Set(found)].sort((a, b) => a - b);
}
