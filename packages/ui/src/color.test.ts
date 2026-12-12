import { describe, expect, it } from "vitest";
import { contrast, sameColor } from "./color.ts";

describe("contrast", () => {
  it.each([
    ["#000000", "#ffffff", 21],
    ["#ffffff", "#ffffff", 1],
    ["oklch(0 0 0)", "oklch(1 0 0)", 21],
    ["#767676", "#ffffff", 4.54],
  ])("between %s and %s is %d:1, either way round", (a, b, ratio) => {
    expect(contrast(a, b)).toBeCloseTo(ratio, 2);
    expect(contrast(b, a)).toBeCloseTo(ratio, 2);
  });

  it.each([
    "red",
    "#fff",
    "rgb(0 0 0)",
    "oklch(0.5 0.1)",
    "x#ffffff",
    "#ffffff;}",
    "xoklch(0.5 0.1 20)",
    "oklch(0.5 0.1 20);}",
    "oklch(0.5 0.1 20x)",
  ])("refuses %j, written otherwise", (color) => {
    expect(() => contrast(color, "#ffffff")).toThrow(`Not a color this helper reads: ${color}`);
  });

  it.each([" #ffffff ", " oklch(1 0 0) ", "oklch( 1  0  0 )"])("reads %j, spaced out", (color) => {
    expect(contrast(color, "#000000")).toBeCloseTo(21, 2);
  });
});

describe("sameColor", () => {
  it("takes a color in OKLCH and in hex for the same, one step apart per channel", () => {
    expect(sameColor("oklch(1 0 0)", "#ffffff")).toBe(true);
    expect(sameColor("#ffffff", "#fefefe")).toBe(true);
    expect(sameColor("#ffffff", "#fdfdfd")).toBe(false);
    expect(sameColor("#ffffff", "#fffffd")).toBe(false);
  });

  it.each([
    ["oklch(0.628 0.2577 29.23)", "#ff0000"],
    ["oklch(0.8664 0.2948 142.5)", "#00ff00"],
    ["oklch(0.452 0.3132 264.05)", "#0000ff"],
    ["oklch(0.6 0.1 200)", "#0d9298"],
  ])("reads %s as %s", (oklch, hex) => {
    expect(sameColor(oklch, hex)).toBe(true);
  });
});
