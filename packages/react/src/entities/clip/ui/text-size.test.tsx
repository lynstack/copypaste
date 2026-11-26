// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { siteLimits } from "#/shared/api";
import { TextSize } from "./text-size";

const shown = (text: string) => render(<TextSize text={text} />).container.textContent;
/** The test site's text limit: 8 KB. */
const MAX = TEST_SITE_LIMITS.maxTextBytes;

describe("TextSize", () => {
  it("shows nothing while the tab knows no limits", () => {
    expect(shown("a".repeat(MAX * 2))).toBe("");
  });

  describe("on the site's limit", () => {
    const known = () => siteLimits.load();

    it("shows nothing for text under half the limit", async () => {
      await known();
      expect(shown("")).toBe("");
      expect(shown("a".repeat(MAX / 2 - 1))).toBe("");
    });

    it("shows the size against the limit from half of it", async () => {
      await known();
      expect(shown("a".repeat(MAX / 2))).toBe("4 KB of 8 KB");
      expect(shown("a".repeat(MAX))).toBe("8 KB of 8 KB");
    });

    it("counts bytes, not characters", async () => {
      await known();
      expect(shown("€".repeat(MAX / 4))).toBe("6 KB of 8 KB");
    });

    it("says when the text is over the limit", async () => {
      await known();
      expect(shown("a".repeat(MAX * 1.5))).toBe("12 KB, over the 8 KB limit");
    });
  });
});
