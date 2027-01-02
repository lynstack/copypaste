import { describe, expect, it } from "vitest";
import { over } from "./color.ts";
import {
  contrast,
  designTokens,
  PRIMARY_HOVER,
  PRIMARY_TINTS,
  TEXT_ON,
  TINTED_SURFACES,
} from "./testing/design-tokens.ts";

const THEMES = ["light", "dark"] as const;
const SURFACES = ["background", "card"] as const;

describe("design tokens", () => {
  it.each(THEMES)(
    "give control borders and device colors 3:1 against each surface (%s)",
    (theme) => {
      const tokens = designTokens()[theme];
      const marks = ["input", "identity-1", "identity-2", "identity-3", "identity-4", "identity-5"];
      for (const mark of marks) {
        for (const surface of SURFACES) {
          const ratio = contrast(tokens[mark] ?? "", tokens[surface] ?? "");
          expect(ratio, `${mark} on ${surface}`).toBeGreaterThanOrEqual(3);
        }
      }
    },
  );

  it.each(THEMES)("give text 4.5:1 against each surface it is drawn on (%s)", (theme) => {
    const tokens = designTokens()[theme];
    for (const [text, surfaces] of Object.entries(TEXT_ON)) {
      for (const surface of surfaces) {
        const ratio = contrast(tokens[text] ?? "", tokens[surface] ?? "");
        expect(ratio, `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(THEMES)(
    "give primary text 4.5:1 on its own tints, and its text on its hover (%s)",
    (theme) => {
      const tokens = designTokens()[theme];
      const [primary, text] = [tokens.primary ?? "", tokens["primary-foreground"] ?? ""];
      for (const surface of TINTED_SURFACES) {
        for (const alpha of PRIMARY_TINTS) {
          const ratio = contrast(primary, over(primary, tokens[surface] ?? "", alpha));
          expect(ratio, `primary on its ${alpha} over ${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const surface of TEXT_ON.primary ?? []) {
        const under = tokens[surface] ?? "";
        const hover = contrast(text, over(primary, under, PRIMARY_HOVER));
        expect(hover, `primary-foreground on its hover over ${surface}`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    },
  );
});
