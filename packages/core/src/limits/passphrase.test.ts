import { describe, expect, it } from "vitest";
import {
  GENERATED_PASSPHRASE_CHARACTERS,
  isShortPassphrase,
  PASSPHRASE_ADVISED_CHARACTERS,
} from "./passphrase.ts";

describe("isShortPassphrase", () => {
  it.each([
    ["an empty passphrase", "", true],
    ["one character under the advised count", "a".repeat(PASSPHRASE_ADVISED_CHARACTERS - 1), true],
    ["the advised count", "a".repeat(PASSPHRASE_ADVISED_CHARACTERS), false],
    // "ế" is one code point and "🔑" one of two UTF-16 units: each counts once, as typed.
    ["accented letters, one under", "ế".repeat(PASSPHRASE_ADVISED_CHARACTERS - 1), true],
    [
      "characters of two UTF-16 units, one under",
      "🔑".repeat(PASSPHRASE_ADVISED_CHARACTERS - 1),
      true,
    ],
    [
      "characters of two UTF-16 units, at the count",
      "🔑".repeat(PASSPHRASE_ADVISED_CHARACTERS),
      false,
    ],
  ])("is %s: %j gives %j", (_case, passphrase, short) => {
    expect(isShortPassphrase(passphrase)).toBe(short);
  });

  it("advises the count NIST SP 800-63B-4 requires of a password used alone", () => {
    expect(PASSPHRASE_ADVISED_CHARACTERS).toBe(15);
  });

  it("never calls a generated passphrase short", () => {
    expect(isShortPassphrase("a".repeat(GENERATED_PASSPHRASE_CHARACTERS))).toBe(false);
  });
});
