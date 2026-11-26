import { describe, expect, it } from "vitest";
import { contrast, designTokens } from "./testing/design-tokens.ts";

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
});
