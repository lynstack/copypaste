// @vitest-environment jsdom
import { buttonRecipe } from "@lynstack/gom-react/button";
import { iconButtonRecipe } from "@lynstack/gom-react/icon-button";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button, buttonVariants, iconButtonVariants } from "./button.tsx";

describe("Button", () => {
  it("is gom's, by the app's names for its looks and sizes", () => {
    const { rerender } = render(<Button>Save</Button>);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.className).toBe(buttonRecipe({ variant: "primary", size: "compact" }));
    rerender(
      <Button variant="warning" size="sm" className="w-full" aria-describedby="why">
        Save
      </Button>,
    );
    expect(save.className).toBe(
      buttonRecipe({ variant: "outline", size: "sm", className: "w-full" }),
    );
    expect(save.getAttribute("aria-describedby")).toBe("why");
  });

  it("has the same classes for a link, and gom's icon button's for an icon alone", () => {
    expect(buttonVariants()).toBe(buttonRecipe({ variant: "primary", size: "compact" }));
    expect(iconButtonVariants()).toBe(iconButtonRecipe({ variant: "ghost", size: "compact" }));
    expect(iconButtonVariants({ variant: "outline", size: "xs", className: "-my-px" })).toBe(
      iconButtonRecipe({ variant: "outline", size: "xs", className: "-my-px" }),
    );
  });
});
