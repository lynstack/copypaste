import { globSync } from "node:fs";
import { type AllowedRawColor, describeRawColors } from "@copypaste/ui/testing";

/** Where a raw color is allowed (packages/ui/AGENTS.md): the lines it may be on, and why. */
const ALLOWED: AllowedRawColor[] = [
  {
    file: "app/icon.svg",
    line: /^\s*\.(?:tile|mark|clip) \{ (?:(?:fill|stroke): #[0-9a-f]+; )+\}$/,
    why: "the app icon, which a browser loads without the stylesheet",
  },
];

const SOURCES = globSync(["{server,ui}/**/*.{ts,tsx,css}", "app/**/*.{ts,tsx,css,svg}"], {
  exclude: (file) => /\.test\.tsx?$/.test(file),
}).sort();

describeRawColors(SOURCES, ALLOWED);
