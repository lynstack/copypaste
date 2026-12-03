import { describe, expect, it } from "vitest";
import { asParagraph } from "./entry-paragraph";

describe("asParagraph", () => {
  // [the text it joins, what goes before the entry]
  it.each([
    ["", ""],
    ["one line", "\n\n"],
    ["a line ended\n", "\n"],
    ["a paragraph ended\n\n", ""],
    ["more blank lines\n\n\n", ""],
  ])("puts the entry in a paragraph of its own after %j", (text, before) => {
    expect(asParagraph(text, "sent in")).toBe(`${before}sent in`);
    expect(`${text}${asParagraph(text, "sent in")}`.endsWith("sent in")).toBe(true);
  });

  it("keeps the entry as it was sent, its own line breaks included", () => {
    expect(asParagraph("text", " two\nlines \n")).toBe("\n\n two\nlines \n");
  });
});
