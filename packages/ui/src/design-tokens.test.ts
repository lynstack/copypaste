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

  // Each text color, and the surfaces it is drawn on.
  const TEXT_ON: Record<string, string[]> = {
    foreground: ["background", "card", "muted"],
    "muted-foreground": ["background", "card", "muted"],
    "card-foreground": ["card"],
    "popover-foreground": ["popover"],
    "secondary-foreground": ["secondary"],
    "accent-foreground": ["accent"],
    "primary-foreground": ["primary"],
    primary: ["background", "card", "secondary"],
    destructive: ["background", "card"],
    "destructive-foreground": ["destructive"],
    "warning-foreground": ["warning", "background", "card"],
    "success-foreground": ["success"],
  };

  it.each(THEMES)("give text 4.5:1 against each surface it is drawn on (%s)", (theme) => {
    const tokens = designTokens()[theme];
    for (const [text, surfaces] of Object.entries(TEXT_ON)) {
      for (const surface of surfaces) {
        const ratio = contrast(tokens[text] ?? "", tokens[surface] ?? "");
        expect(ratio, `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
