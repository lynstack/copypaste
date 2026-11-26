import { globSync } from "node:fs";
import { type AllowedRawColor, describeRawColors } from "@copypaste/ui/testing";

/** Where a raw color is allowed (packages/ui/AGENTS.md): the lines it may be on, and why. */
const ALLOWED: AllowedRawColor[] = [
  {
    file: "src/proxy/lock-page.ts",
    line: /^(?::root|@media \(prefers-color-scheme:dark\))\{.*--background:oklch\(/,
    why: "the lock page's copy of the tokens, its stylesheet being locked",
  },
  {
    file: "src/proxy/lock-page.ts",
    line: /^main\{.*box-shadow:0 1px 2px rgb\(0 0 0 /,
    why: "the lock page's black card shadow, as Tailwind's shadows",
  },
];

const SOURCES = globSync(["src/**/*.ts"])
  .filter((file) => !/\.test\.ts$/.test(file))
  .sort();

describeRawColors(SOURCES, ALLOWED);
