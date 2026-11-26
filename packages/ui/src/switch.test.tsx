// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Switch } from "./switch.tsx";

describe("Switch", () => {
  it("is a switch named by its label, described by what it does, that asks to flip", async () => {
    const onCheckedChange = vi.fn();
    render(
      <Switch
        checked={false}
        onCheckedChange={onCheckedChange}
        label="Burn after reading"
        description="Deleted the first time someone opens it."
      />,
    );
    const toggle = screen.getByRole("switch", {
      name: "Burn after reading",
      description: "Deleted the first time someone opens it.",
    });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    await userEvent.setup().click(toggle);
    expect(onCheckedChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("shows the state it is given, and no description when it has none", () => {
    render(<Switch checked onCheckedChange={vi.fn()} label="Remember" />);
    const toggle = screen.getByRole("switch", { name: "Remember" }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(toggle.getAttribute("aria-describedby")).toBeNull();
  });
});
