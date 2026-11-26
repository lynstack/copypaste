// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge, badgeVariants } from "./badge.tsx";

describe("Badge", () => {
  it("is a span of its variant's classes, taking the caller's layout and attributes", () => {
    render(
      <Badge variant="muted" className="ml-2" title="Expires soon">
        1 day
      </Badge>,
    );
    const badge = screen.getByText("1 day");
    expect(badge.tagName).toBe("SPAN");
    expect(badge.getAttribute("title")).toBe("Expires soon");
    expect(badge.className).toBe(badgeVariants({ variant: "muted", className: "ml-2" }));
  });
});
