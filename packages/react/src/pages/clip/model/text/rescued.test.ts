// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { verbatim } from "#/shared/i18n";
import { joinWords, rescue, rescuedWords } from "./rescued";

describe("joinWords", () => {
  it("keeps each part as it was, how it is kept included, under the later reason", () => {
    const plain = rescue("a", verbatim("earlier"), "plain");
    const secret = rescue("b", verbatim("later"), null);
    const joined = joinWords(plain, secret);
    expect(joined.pieces.map((piece) => piece.storedAs)).toEqual(["plain", null]);
    expect(rescuedWords(joined)).toBe("a\n\nb");
    expect(joined.reason).toBe(secret.reason);
  });
});
