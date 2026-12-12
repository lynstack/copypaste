import { describe, expect, it, vi } from "vitest";
import { generateClipMetadata } from "./clip-metadata";

const language = vi.hoisted(() => ({ current: "en" }));
vi.mock("next/root-params", () => ({ lang: async () => language.current }));

describe("a clip page's metadata", () => {
  it.each([
    ["en", "Clip"],
    ["vi", "Trang clip"],
    ["xx", "Clip"],
  ])(
    // The root layout's template follows the title with the site's name.
    "is titled in the page's language (%s), naming no clip, and unindexed",
    async (lang, title) => {
      language.current = lang;
      expect(await generateClipMetadata()).toEqual({
        title,
        robots: { index: false, follow: false },
      });
    },
  );
});
