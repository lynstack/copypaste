import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RAW_COLOR, rawColorLines } from "./testing/raw-colors.ts";

describe("raw colors", () => {
  it("are nowhere: every color is one of gom's tokens", () => {
    const files = globSync(["styles.css", "src/**/*.{ts,tsx}"]).filter(
      (file) => !/\.test\.tsx?$|^src\/testing\//.test(file),
    );
    expect(files).toContain("styles.css");
    expect(rawColorLines(files).map(({ at, text }) => `${at}: ${text.trim()}`)).toEqual([]);
  });

  it.each([
    ["a hex value", `color: "#fafaf9"`],
    ["a CSS function", "background:oklch(1 0 0)"],
    ["a Tailwind palette class", `className="text-red-500"`],
    ["black or white", `className="bg-white/50"`],
    ["a palette variable", "var(--color-teal-700)"],
  ])("are found when written as %s", (_, text) => {
    expect(text.match(RAW_COLOR)).not.toBeNull();
  });

  it.each([
    ["a token class", `className="bg-primary text-muted-foreground"`],
    ["a URL fragment", `href="/clip#abc"`],
    ["an issue number", "testing-library#1197"],
    ["an HTML entity", "&#8203;"],
    ["oklab in color-mix", "color-mix(in oklab,var(--primary) 12%,transparent)"],
  ])("are not found in %s", (_, text) => {
    expect(text.match(RAW_COLOR)).toBeNull();
  });
});
