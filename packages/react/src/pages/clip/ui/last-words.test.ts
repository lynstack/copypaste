// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLastWords } from "./last-words";

describe("useLastWords", () => {
  it("gives the words, and once they turn empty the last that weren't", () => {
    const { result, rerender } = renderHook(({ words }) => useLastWords(words), {
      initialProps: { words: "" },
    });
    expect(result.current).toBe("");
    rerender({ words: "Retrying." });
    expect(result.current).toBe("Retrying.");
    rerender({ words: "" });
    expect(result.current).toBe("Retrying.");
    rerender({ words: "Expired." });
    expect(result.current).toBe("Expired.");
  });
});
