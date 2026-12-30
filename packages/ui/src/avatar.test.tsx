// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TypingMark } from "./avatar.tsx";

describe("TypingMark", () => {
  it("pulses three dots one after another", () => {
    const { container } = render(<TypingMark />);
    const dots = [...(container.firstElementChild?.children ?? [])] as HTMLElement[];
    expect(dots.map((dot) => dot.style.animationDelay)).toEqual(["0ms", "150ms", "300ms"]);
  });
});
