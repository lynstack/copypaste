// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { Logo } from "@copypaste/react/shared/ui";
import { designTokens, sameColor } from "@copypaste/ui/testing";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

const iconSvg = readFileSync("app/icon.svg", "utf8");

/** Each shape's tag and geometry, without the attributes that only color it. */
function shapes(svg: Element) {
  return [...svg.querySelectorAll("rect, path")].map((shape) => ({
    tag: shape.tagName,
    ...Object.fromEntries(
      ["x", "y", "width", "height", "rx", "d", "stroke-width"].map((name) => [
        name,
        shape.getAttribute(name),
      ]),
    ),
  }));
}

describe("Logo", () => {
  it("draws the same shape as the favicon", () => {
    const { container } = render(<Logo />);
    const favicon = new DOMParser().parseFromString(iconSvg, "image/svg+xml").documentElement;
    const logoShapes = shapes(container.querySelector("svg") as Element);
    expect(logoShapes).toHaveLength(4);
    expect(logoShapes).toEqual(shapes(favicon));
  });

  it("colors the favicon with the primary tokens of each theme", () => {
    const { light, dark } = designTokens();
    const [lightCss = "", darkCss = ""] = iconSvg.split("prefers-color-scheme");
    const color = (css: string, rule: string, property: "fill" | "stroke") =>
      new RegExp(`\\.${rule} \\{[^}]*\\b${property}: (#[0-9a-f]{6});`).exec(css)?.[1] ?? "none";
    const painted = [
      ["tile", "fill", "primary"],
      ["mark", "stroke", "primary-foreground"],
      ["clip", "fill", "primary-foreground"],
      ["clip", "stroke", "primary"],
    ] as const;
    for (const [css, tokens] of [
      [lightCss, light],
      [darkCss, dark],
    ] as const) {
      for (const [rule, property, token] of painted) {
        expect([
          rule,
          property,
          sameColor(color(css, rule, property), tokens[token] ?? ""),
        ]).toEqual([rule, property, true]);
      }
    }
  });
});
