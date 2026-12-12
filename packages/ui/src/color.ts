// Colors as the design tokens write them, and how far apart two of them read.

const toByte = (linear: number) => {
  const v = Math.min(1, Math.max(0, linear));
  return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
};

/** A color's 8-bit sRGB channels: red, green and blue. */
type Rgb = [number, number, number];

/** A color written in six-digit hex or in OKLCH, as 8-bit sRGB channels; throws for any other. */
function srgb(color: string): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (hex) {
    const byte = (at: number) => parseInt(hex.slice(at, at + 2), 16);
    return [byte(0), byte(2), byte(4)];
  }
  const oklch = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(color.trim());
  if (!oklch) throw new Error(`Not a color this helper reads: ${color}`);
  const [L, C, h] = oklch.slice(1).map(Number) as [number, number, number];
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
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
