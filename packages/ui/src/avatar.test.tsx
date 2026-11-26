// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Avatar, AVATAR_COLORS, TypingMark } from "./avatar.tsx";

describe("Avatar", () => {
  it("offers one color per identity color", () => {
    expect(AVATAR_COLORS).toEqual([1, 2, 3, 4, 5]);
  });

  it("shows the initial, hidden from screen readers, with a mark only when given", () => {
    const { container, rerender } = render(<Avatar initial="a" color={2} />);
    const root = container.firstElementChild;
    expect(root?.getAttribute("aria-hidden")).toBe("true");
    expect(root?.textContent).toBe("a");
    expect(root?.children).toHaveLength(1);
    rerender(<Avatar initial="a" color={2} mark={<TypingMark />} />);
    expect(root?.children).toHaveLength(2);
  });
});

describe("TypingMark", () => {
  it("pulses three dots one after another", () => {
    const { container } = render(<TypingMark />);
    const dots = [...(container.firstElementChild?.children ?? [])] as HTMLElement[];
    expect(dots.map((dot) => dot.style.animationDelay)).toEqual(["0ms", "150ms", "300ms"]);
  });
});
