import { readFileSync } from "node:fs";

const PALETTE =
  "black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d+";

/** A color written as itself rather than as a design token: CSS values and Tailwind's palette. */
export const RAW_COLOR = new RegExp(
  [
    String.raw`(?<![\w/&])#[0-9a-fA-F]{3,8}\b`,
    String.raw`\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(`,
    String.raw`--color-(?:${PALETTE})\b`,
    String.raw`\b(?:bg|text|border|ring|fill|stroke|shadow|from|via|to|outline|decoration|accent|caret|divide|placeholder)-(?:${PALETTE})\b`,
  ].join("|"),
  "g",
);

/** A raw color found: the file and line it is on, and the line's text. */
export type RawColorLine = { file: string; text: string; at: string };

/** Each raw color in `files` (paths from the working folder), as `file:line: text`. */
export function rawColorLines(files: readonly string[]): RawColorLine[] {
  return files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((text, i) =>
        [...text.matchAll(RAW_COLOR)].map(() => ({ file, text, at: `${file}:${i + 1}` })),
      ),
  );
}
