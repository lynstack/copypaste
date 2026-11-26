import { globSync } from "node:fs";
import { type AllowedRawColor, describeRawColors } from "@copypaste/ui/testing";

/** Where a raw color is allowed (packages/ui/AGENTS.md): the lines it may be on, and why. */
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
  {
    file: "src/pages/clip/ui/panel/clip-panel.tsx",
    line: /<Dialog\.Backdrop className=\{`fixed inset-0 bg-black\/50 /,
    why: "the black scrim behind a sheet, as shadcn/ui's overlay",
  },
  {
    file: "src/pages/clip/ui/panel/share-menu.tsx",
    line: /^\s*className="size-52 rounded-lg bg-white p-2"$/,
    why: "the QR code's white quiet zone, which scanners need in both themes",
  },
];

const SOURCES = globSync(["styles.css", "src/**/*.{ts,tsx,css}"])
  .filter((file) => !/\.test\.tsx?$/.test(file))
  .sort();

describeRawColors(SOURCES, ALLOWED);
