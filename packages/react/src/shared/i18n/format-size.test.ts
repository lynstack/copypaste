import { describe, expect, it } from "vitest";
import { formatSize } from "./format-size";

describe("formatSize", () => {
  it.each([
    [0, "0 B"],
    [1023, "1,023 B"],
    [1024, "1 KB"],
    [1536, "1.5 KB"],
    [10 * 1024 * 1024, "10 MB"],
  ])("formats %d bytes as %j in English", (bytes, expected) => {
    expect(formatSize(bytes, "en")).toBe(expected);
  });

  it("uses the language's decimal separator", () => {
    expect(formatSize(1536, "vi")).toBe("1,5 KB");
  });
});
