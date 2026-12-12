import { describe, expect, it, vi } from "vitest";
import { generateMemorableSlug, isValidSlug, normalizeSlug } from "./slug.ts";

describe("normalizeSlug", () => {
  it.each([
    ["  My Clip  ", "my-clip"],
    ["hello_world", "hello-world"],
    ["a  b\tc", "a-b-c"],
    ["--edge--", "edge"],
    ["Tiếng Việt!", "ting-vit"],
    ["a---b", "a-b"],
    ["", ""],
  ])("normalizes %j to %j", (input, expected) => {
    expect(normalizeSlug(input)).toBe(expected);
  });
});

describe("isValidSlug", () => {
  it.each(["a", "abc", "a-b", "0", "x".repeat(64)])("accepts %j", (slug) => {
    expect(isValidSlug(slug)).toBe(true);
  });

  it.each(["", "-a", "a-", "A", "a_b", "a b", "x".repeat(65)])("rejects %j", (slug) => {
    expect(isValidSlug(slug)).toBe(false);
  });

  it.each(["api", "clip", "copypaste-app"])(
    "takes %j, which the site also serves: a name is never a path",
    (slug) => {
      expect(isValidSlug(slug)).toBe(true);
    },
  );
});

describe("generateMemorableSlug", () => {
  it("produces four words and four digits that form a valid slug", () => {
    for (let i = 0; i < 200; i++) {
      const slug = generateMemorableSlug();
      expect(slug).toMatch(/^[a-z]+-[a-z]+-[a-z]+-[a-z]+-\d{4}$/);
      expect(isValidSlug(slug)).toBe(true);
    }
  });

  it("draws again a random value that would favor low digits", () => {
    // 2^32 isn't a multiple of 10,000: its last 7,296 values would make 0000–7295 likelier.
    const firstDrawnAgain = 2 ** 32 - 7_296;
    const values = [0, 0, 0, 0, firstDrawnAgain, firstDrawnAgain - 1];
    const random = vi.spyOn(crypto, "getRandomValues").mockImplementation((into) => {
      (into as Uint32Array).set([values.shift() ?? 0]);
      return into;
    });
    expect(generateMemorableSlug()).toBe("amber-acorn-amber-acorn-9999");
    expect(random).toHaveBeenCalledTimes(6);
  });

  it("does not repeat in practice", () => {
    const slugs = new Set(Array.from({ length: 500 }, generateMemorableSlug));
    expect(slugs.size).toBe(500);
  });
});
