// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { brandStyle, brandStyleBySystem } from "./brand.ts";

describe("brandStyle", () => {
  it("sets the primary color, the text on it and the focus ring in each theme branded", () => {
    expect(
      brandStyle({
        light: { primary: "#00785f", primaryForeground: "oklch(1 0 0)" },
        dark: { primary: "#5fceb3", primaryForeground: "oklch(0.17 0.006 280)" },
      }),
    ).toBe(
      ":root:root:not(.dark){--primary:#00785f;--primary-foreground:oklch(1 0 0);--ring:#00785f}" +
        ":root:root.dark{--primary:#5fceb3;--primary-foreground:oklch(0.17 0.006 280);--ring:#5fceb3}",
    );
  });

  it("leaves a theme the site doesn't brand to the app's tokens", () => {
    expect(brandStyle({})).toBe("");
    expect(brandStyle({ dark: { primary: "#5fceb3", primaryForeground: "#000000" } })).toBe(
      ":root:root.dark{--primary:#5fceb3;--primary-foreground:#000000;--ring:#5fceb3}",
    );
  });

  it.each([
    [{ light: { primary: "#000000;}body{display:none", primaryForeground: "#ffffff" } }, "light"],
    [{ dark: { primary: "#000000", primaryForeground: "red" } }, "dark"],
  ])("refuses to write a value that isn't a color into the style (%j)", (tokens, theme) => {
    expect(() => brandStyle(tokens)).toThrow(
      `A brand color of the ${theme} theme isn't a color in hex or OKLCH`,
    );
  });
});

describe("the brand style on a page", () => {
  // styles.css's own rules, then the brand's, as a page loads them in either order.
  const APP = ":root{--primary:oklch(0.46 0.2 282)}.dark{--primary:oklch(0.75 0.13 285)}";

  const primaryIn = (theme: "light" | "dark", css: string) => {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    document.documentElement.className = theme === "dark" ? "dark" : "";
    try {
      return getComputedStyle(document.documentElement).getPropertyValue("--primary").trim();
    } finally {
      style.remove();
      document.documentElement.className = "";
    }
  };

  it.each([
    ["after", (brand: string) => APP + brand],
    ["before", (brand: string) => brand + APP],
  ])("brands only the theme it sets, loaded %s the app's", (_, page) => {
    const light = brandStyle({ light: { primary: "#00785f", primaryForeground: "#ffffff" } });
    expect(primaryIn("light", page(light))).toBe("#00785f");
    expect(primaryIn("dark", page(light))).toBe("oklch(0.75 0.13 285)");
    const dark = brandStyle({ dark: { primary: "#5fceb3", primaryForeground: "#000000" } });
    expect(primaryIn("light", page(dark))).toBe("oklch(0.46 0.2 282)");
    expect(primaryIn("dark", page(dark))).toBe("#5fceb3");
  });
});

describe("brandStyleBySystem", () => {
  const light = { primary: "#006b55", primaryForeground: "oklch(1 0 0)" };
  const dark = { primary: "#5fceb3", primaryForeground: "#000000" };

  it("brands each theme the system picks, and only those the site sets", () => {
    const lightRule =
      "@media (prefers-color-scheme:light){:root{--primary:#006b55;--primary-foreground:oklch(1 0 0);--ring:#006b55}}";
    const darkRule =
      "@media (prefers-color-scheme:dark){:root{--primary:#5fceb3;--primary-foreground:#000000;--ring:#5fceb3}}";
    expect(brandStyleBySystem({ light, dark })).toBe(lightRule + darkRule);
    expect(brandStyleBySystem({ light })).toBe(lightRule);
    expect(brandStyleBySystem({ dark })).toBe(darkRule);
    expect(brandStyleBySystem({})).toBe("");
  });

  it("refuses to write a value that isn't a color", () => {
    expect(() =>
      brandStyleBySystem({ dark: { primary: "x}", primaryForeground: "#000000" } }),
    ).toThrow("A brand color of the dark theme isn't a color in hex or OKLCH");
  });
});
