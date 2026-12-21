// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { scrollToShow } from "./scroll-to-show";

/** An element that records how it was asked to scroll into view, which jsdom has no way to. */
function scrolling() {
  const scrollIntoView = vi.fn();
  return {
    element: Object.assign(document.createElement("p"), { scrollIntoView }),
    scrollIntoView,
  };
}

const motion = (reduce: boolean) => (query: string) => ({
  matches: query === "(prefers-reduced-motion: reduce)" && reduce,
});

describe("scrollToShow", () => {
  it.each([
    ["glides where motion is welcome", motion(false), "smooth"],
    ["jumps where less motion was asked for", motion(true), "auto"],
    ["jumps in a browser that can't say", undefined, "auto"],
  ] as const)("%s", (_, matchMedia, behavior) => {
    vi.stubGlobal("matchMedia", matchMedia);
    const { element, scrollIntoView } = scrolling();
    scrollToShow(element, "center");
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "center", behavior });
  });

  it("leaves an element that can't scroll into view where it is", () => {
    expect(() => scrollToShow(document.createElement("p"), "nearest")).not.toThrow();
  });
});
