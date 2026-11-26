import { describe, expect, it, vi } from "vitest";
import { generateClipMetadata } from "./clip-metadata";

const language = vi.hoisted(() => ({ current: "en" }));
vi.mock("next/root-params", () => ({ lang: async () => language.current }));

describe("a clip page's metadata", () => {
  it.each([
    ["en", "Clip · CopyPaste"],
    ["vi", "Trang clip · CopyPaste"],
    ["xx", "Clip · CopyPaste"],
  ])(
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
