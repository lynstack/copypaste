// Colors as the design tokens write them, and how far apart two of them read.

const toByte = (linear: number) => {
  const v = Math.min(1, Math.max(0, linear));
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
};

/** A color's three sRGB channels: red, green and blue. */
type Rgb = [number, number, number];

/** A number as OKLCH writes one: digits, with a fraction or without; never `1.2.3` or `.`. */
const NUMBER = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
const OKLCH = new RegExp(String.raw`^oklch\(\s*${NUMBER}\s+${NUMBER}\s+${NUMBER}\s*\)$`);

/**
 * A color written in six-digit hex, as its 8-bit channels; or in OKLCH, as its linear-light sRGB
 * channels, which fall outside 0–1 for a color sRGB can't show. Throws for any other.
 */
function parse(color: string): { hex: Rgb } | { linear: Rgb } {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (hex) {
    const byte = (at: number) => parseInt(hex.slice(at, at + 2), 16);
    return { hex: [byte(0), byte(2), byte(4)] };
  }
  const oklch = OKLCH.exec(color.trim());
  if (!oklch) throw new Error(`Not a color this helper reads: ${color}`);
  const [L, C, h] = oklch.slice(1).map(Number) as [number, number, number];
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    linear: [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ],
  };
}

/** A color written in six-digit hex or in OKLCH, as 8-bit sRGB channels; throws for any other. */
function srgb(color: string): Rgb {
  const parsed = parse(color);
  if ("hex" in parsed) return parsed.hex;
  const [r, g, b] = parsed.linear;
  return [toByte(r), toByte(g), toByte(b)];
}

/** How far past sRGB a channel may reach and still be shown as written: OKLCH's rounding. */
const GAMUT_SLACK = 0.0005;

/**
 * Whether every screen shows `color` as written: one in hex always; one in OKLCH when sRGB holds
 * it, else a wide-gamut screen shows what a contrast measured here doesn't. Throws for a color
 * this module doesn't read.
 */
export function inSrgbGamut(color: string): boolean {
  const parsed = parse(color);
  return "hex" in parsed || parsed.linear.every((v) => v >= -GAMUT_SLACK && v <= 1 + GAMUT_SLACK);
}

/** `color` at `alpha` (0–1) laid over `surface`, as a page blends them: in hex. */
export function over(color: string, alpha: number, surface: string): string {
  const [top, bottom] = [srgb(color), srgb(surface)];
  const blend = (i: 0 | 1 | 2) =>
    Math.round(alpha * top[i] + (1 - alpha) * bottom[i])
      .toString(16)
      .padStart(2, "0");
  return `#${blend(0)}${blend(1)}${blend(2)}`;
}

/** Whether `color` is written in six-digit hex or in OKLCH, the forms this module reads. */
export function isColor(color: string): boolean {
  try {
    srgb(color);
    return true;
  } catch {
    return false;
  }
}

/** Whether two colors show the same, allowing one step per channel for the rounding of OKLCH. */
export function sameColor(a: string, b: string): boolean {
  const [x, y] = [srgb(a), srgb(b)];
  return Math.max(Math.abs(x[0] - y[0]), Math.abs(x[1] - y[1]), Math.abs(x[2] - y[2])) <= 1;
}

/** The WCAG contrast ratio between two colors (1 to 21). */
export function contrast(a: string, b: string): number {
  const luminance = (color: string) => {
    const linear = (byte: number) => {
      const v = byte / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const [r, g, bl] = srgb(color);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(bl);
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
