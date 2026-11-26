import { readFileSync } from "node:fs";
import path from "node:path";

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

const toByte = (linear: number) => {
  const v = Math.min(1, Math.max(0, linear));
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
};

/** A `#rrggbb` or `oklch(L C h)` color as 8-bit sRGB channels. */
function srgb(color: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (hex) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const oklch = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(color.trim());
  if (!oklch) throw new Error(`Not a color this helper reads: ${color}`);
  const [L, C, h] = oklch.slice(1).map(Number) as [number, number, number];
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toByte);
}

/** Whether two colors show the same, allowing one step per channel for the rounding of OKLCH. */
export function sameColor(a: string, b: string): boolean {
  const [x, y] = [srgb(a), srgb(b)];
  return x.every((channel, i) => Math.abs(channel - (y[i] ?? Infinity)) <= 1);
}

/** The WCAG contrast ratio between two colors (1 to 21). */
export function contrast(a: string, b: string): number {
  const luminance = (color: string) => {
    const [r = 0, g = 0, bl = 0] = srgb(color).map((byte) => {
      const v = byte / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
