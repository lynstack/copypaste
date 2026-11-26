import { globSync } from "node:fs";
import { type AllowedRawColor, describeRawColors } from "@copypaste/ui/testing";

/** Where a raw color is allowed (packages/ui/AGENTS.md): the lines it may be on, and why. */
const ALLOWED: AllowedRawColor[] = [];

const SOURCES = globSync(["styles.css", "src/**/*.{ts,tsx,css}"])
  .filter((file) => !/\.test\.tsx?$/.test(file))
  .sort();

describeRawColors(SOURCES, ALLOWED);
