import { describe, expect, it } from "vitest";
import { rawColorLines, type RawColorLine } from "./raw-colors.ts";

/** A place a raw color is allowed (packages/ui/AGENTS.md): the lines it may be on, and why. */
export type AllowedRawColor = { file: string; line: RegExp; why: string };

/**
 * The raw-colors suite of a package: no raw color in `sources` (paths from the working folder)
 * but on an `allowed` line, and each allowed place still holding one.
 */
export function describeRawColors(sources: readonly string[], allowed: readonly AllowedRawColor[]) {
  const allows = (entry: AllowedRawColor, { file, text }: RawColorLine) =>
    entry.file === file && entry.line.test(text);

  describe("raw colors", () => {
    it("are only where their purpose fixes them; everything else uses a token", () => {
      const stray = rawColorLines(sources)
        .filter((found) => !allowed.some((entry) => allows(entry, found)))
        .map((found) => `${found.at}: ${found.text.trim().slice(0, 100)}`);
      expect(stray).toEqual([]);
    });

    it.each(allowed.map((entry) => [entry.why, entry] as const))(
      "each allowed place still holds one (%s)",
      (_, entry) => {
        expect(rawColorLines(sources).some((found) => allows(entry, found))).toBe(true);
      },
    );
  });
}
