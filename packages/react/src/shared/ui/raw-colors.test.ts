import { globSync } from "node:fs";
import { type AllowedRawColor, describeRawColors } from "@copypaste/ui/testing";

/** Where a raw color is allowed: the lines it may be on, and why. */
const ALLOWED: AllowedRawColor[] = [
  {
    file: "src/app/layout/language-flag.tsx",
    line: /\bfill="#[0-9a-f]+"/,
    why: "the language flags' own colors",
  },
  {
    file: "src/app/theme/theme.ts",
    line: /^export const THEME_COLORS = /,
    why: "the theme-color meta, mirroring the background tokens",
  },
];

const SOURCES = globSync(["styles.css", "src/**/*.{ts,tsx,css}"])
  .filter((file) => !/\.test\.tsx?$/.test(file))
  .sort();

describeRawColors(SOURCES, ALLOWED);
