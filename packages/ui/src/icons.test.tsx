// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as formatIcons from "./format-icons.tsx";
import * as allIcons from "./icons.tsx";

// gom's, at a size of its own.
const { Spinner: _, ...icons } = allIcons;

describe("icons", () => {
  it.each(Object.entries({ ...icons, ...formatIcons }))(
    "%s draws a decorative icon at the text's size",
    (_name, Icon) => {
      const { container } = render(<Icon />);
      const svg = container.querySelector("svg");
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      expect([svg?.getAttribute("width"), svg?.getAttribute("height")]).toEqual(["1em", "1em"]);
      expect(svg?.firstElementChild).not.toBeNull();
    },
  );
});
