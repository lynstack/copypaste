// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SegmentedControl } from "./segmented-control.tsx";

describe("SegmentedControl", () => {
  it.each(["default", "sm"] as const)(
    "names an option in its own language where it has one (size %s)",
    (size) => {
      render(
        <SegmentedControl
          label="Language"
          value="en"
          size={size}
          options={[
            { value: "en", label: "English" },
            { value: "vi", label: "Tiếng Việt", lang: "vi" },
          ]}
          onValueChange={() => {}}
        />,
      );
      expect(screen.getByText("Tiếng Việt").closest("[lang]")?.getAttribute("lang")).toBe("vi");
      expect(screen.getByText("English").closest("[lang]")).toBeNull();
    },
  );

  it("is small only when told", () => {
    const classesOf = (size?: "default" | "sm") => {
      const { unmount } = render(
        <SegmentedControl
          label="View"
          value="a"
          size={size}
          options={[{ value: "a", label: "A" }]}
          onValueChange={() => {}}
        />,
      );
      const classes = screen.getByRole("radio", { name: "A" }).closest("label")?.className ?? "";
      unmount();
      return classes.split(" ");
    };
    expect(classesOf("sm")).toContain("min-h-7");
    expect(classesOf("default")).not.toContain("min-h-7");
    expect(classesOf()).toEqual(classesOf("default"));
  });
});
