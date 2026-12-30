// @vitest-environment jsdom
import { buttonRecipe } from "@lynstack/gom-react/button";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge, badgeVariants, statusButtonVariants } from "./badge.tsx";

describe("Badge", () => {
  it("has an edge, in the look the app names, as an element of the app's own does", () => {
    render(<Badge>1 day</Badge>);
    expect(screen.getByText("1 day").closest("span")?.className).toBe(badgeVariants());
    render(<Badge variant="outline">Kept</Badge>);
    expect(screen.getByText("Kept").closest("span")?.className).toBe(
      badgeVariants({ variant: "outline" }),
    );
    expect(badgeVariants({ variant: "outline" })).not.toBe(badgeVariants());
  });
});

describe("statusButtonVariants", () => {
  it("is a button in its state's color, a badge's height unless told", () => {
    expect(statusButtonVariants({ variant: "warning" })).toBe(
      buttonRecipe({ variant: "warning", size: "xs" }),
    );
    expect(statusButtonVariants({ variant: "success", size: "md", className: "w-full" })).toBe(
      buttonRecipe({ variant: "success", size: "md", className: "w-full" }),
    );
  });
});
