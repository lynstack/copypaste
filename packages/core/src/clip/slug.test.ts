import { describe, expect, it } from "vitest";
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

  it("does not repeat in practice", () => {
    const slugs = new Set(Array.from({ length: 500 }, generateMemorableSlug));
    expect(slugs.size).toBe(500);
  });
});
