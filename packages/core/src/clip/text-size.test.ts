import { describe, expect, it } from "vitest";
import {
  pasteOverflows,
  replaceUnstorableText,
  textBytes,
  textFits,
  isStorableText,
  unstorableAt,
  removeUnstorableText,
} from "./text-size.ts";

// A site's limit: a multiple of 4 that leaves a remainder past its thirds.
const MAX_CONTENT_BYTES = 512 * 1024;

describe("textBytes", () => {
  it("counts UTF-8 bytes", () => {
    expect(textBytes("")).toBe(0);
    expect(textBytes("abc")).toBe(3);
    expect(textBytes("é")).toBe(2);
    expect(textBytes("€")).toBe(3);
    expect(textBytes("😀")).toBe(4);
  });
});

describe("textFits", () => {
  it("takes text up to the limit, counted in UTF-8 bytes", () => {
    expect(textFits("", MAX_CONTENT_BYTES)).toBe(true);
    expect(textFits("a".repeat(MAX_CONTENT_BYTES), MAX_CONTENT_BYTES)).toBe(true);
    expect(textFits("a".repeat(MAX_CONTENT_BYTES + 1), MAX_CONTENT_BYTES)).toBe(false);
  });

  it("counts characters that take several bytes", () => {
    const quarter = MAX_CONTENT_BYTES / 4;
    // Each "€" is one UTF-16 unit but three bytes.
    expect(textFits("€".repeat(quarter), MAX_CONTENT_BYTES)).toBe(true);
    expect(textFits("€".repeat(Math.floor(MAX_CONTENT_BYTES / 3) + 1), MAX_CONTENT_BYTES)).toBe(
      false,
    );
    expect(textFits("😀".repeat(MAX_CONTENT_BYTES / 4), MAX_CONTENT_BYTES)).toBe(true);
    expect(textFits(`${"😀".repeat(MAX_CONTENT_BYTES / 4)}a`, MAX_CONTENT_BYTES)).toBe(false);
  });

  it("agrees with textBytes around the limit", () => {
    const near = "€".repeat(Math.floor(MAX_CONTENT_BYTES / 3)) + "a".repeat(MAX_CONTENT_BYTES % 3);
    expect(textBytes(near)).toBe(MAX_CONTENT_BYTES);
    expect(textFits(near, MAX_CONTENT_BYTES)).toBe(true);
    expect(textFits(`${near}a`, MAX_CONTENT_BYTES)).toBe(false);
  });
});

describe("pasteOverflows", () => {
  const half = "a".repeat(MAX_CONTENT_BYTES / 2);

  it("measures the text the paste would leave", () => {
    expect(pasteOverflows(half, [half.length, half.length], half, MAX_CONTENT_BYTES)).toBe(false);
    expect(pasteOverflows(half, [half.length, half.length], `${half}a`, MAX_CONTENT_BYTES)).toBe(
      true,
    );
  });

  it("counts the selected text as replaced", () => {
    const text = `${half}b`;
    expect(pasteOverflows(text, [text.length, text.length], half, MAX_CONTENT_BYTES)).toBe(true);
    expect(pasteOverflows(text, [half.length, text.length], half, MAX_CONTENT_BYTES)).toBe(false);
  });

  it("leaves text already over the limit to the paste", () => {
    const over = "a".repeat(MAX_CONTENT_BYTES + 1);
    expect(pasteOverflows(over, [over.length, over.length], "x", MAX_CONTENT_BYTES)).toBe(false);
    expect(pasteOverflows(over, [0, over.length], `${over}a`, MAX_CONTENT_BYTES)).toBe(true);
  });
});

describe("isStorableText", () => {
  it.each([
    ["plain text", "hello", true],
    ["the empty text", "", true],
    ["other control characters", "a\u0001\u001b[31m\u007f", true],
    ["a whole surrogate pair", "😀", true],
    ["a NUL", "a\u0000b", false],
    ["a lone high surrogate", "a\ud800b", false],
    ["a lone low surrogate", "a\udc00b", false],
    ["a pair's halves swapped", "\ude00\ud83d", false],
  ])("takes %s: %j", (_case, text, storable) => {
    expect(isStorableText(text)).toBe(storable);
  });
});

describe("unstorableAt", () => {
  it.each([
    ["", []],
    ["plain 😀", []],
    ["\u0000a\u0000", [0, 2]],
    ["a\ud800😀\udc00", [1, 4]],
  ])("finds what %j can't store at %j", (text, at) => {
    expect(unstorableAt(text)).toEqual(at);
  });
});

describe("replaceUnstorableText", () => {
  it.each([
    ["keeps text it can store", "a\u0001😀", "a\u0001😀"],
    ["replaces every NUL", "\u0000a\u0000", "\uFFFDa\uFFFD"],
    ["replaces lone surrogates, keeping pairs", "\ud800😀\udc00", "\uFFFD😀\uFFFD"],
  ])("%s", (_case, text, stored) => {
    expect(replaceUnstorableText(text)).toBe(stored);
    expect(replaceUnstorableText(text)).toHaveLength(text.length);
    expect(isStorableText(replaceUnstorableText(text))).toBe(true);
  });
});

describe("removeUnstorableText", () => {
  it.each([
    ["keeps text it can store", "a\u0001😀", "a\u0001😀"],
    ["removes every NUL", "\u0000a\u0000", "a"],
    ["removes lone surrogates, keeping pairs", "\ud800😀\udc00", "😀"],
  ])("%s", (_case, text, stored) => {
    expect(removeUnstorableText(text)).toBe(stored);
    expect(text.length - removeUnstorableText(text).length).toBe(unstorableAt(text).length);
  });
});
