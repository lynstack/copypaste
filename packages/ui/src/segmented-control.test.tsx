// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SegmentedControl } from "./segmented-control.tsx";

const OPTIONS = [
  { value: "light", label: "Light", icon: <svg aria-label="sun" /> },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

function Example({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState<(typeof OPTIONS)[number]["value"]>("system");
  return (
    <SegmentedControl
      label="Theme"
      value={value}
      options={OPTIONS}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const radio = (name: string) => screen.getByRole("radio", { name });

describe("SegmentedControl", () => {
  it("is one radio group named by its label, its value the checked choice", () => {
    render(<Example onChange={() => {}} />);
    expect(screen.getByRole("radiogroup", { name: "Theme" })).not.toBeNull();
    expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).checked)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("shows a choice's icon before its words, inside its press target", () => {
    render(<Example onChange={() => {}} />);
    expect(screen.getByLabelText("sun").nextElementSibling?.textContent).toBe("Light");
  });

  it("chooses a choice on a press, calling back with its value", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Example onChange={onChange} />);
    await user.click(screen.getByText("Dark"));
    expect(onChange).toHaveBeenLastCalledWith("dark");
    expect((radio("Dark") as HTMLInputElement).checked).toBe(true);
  });

  it("may name itself for screen readers alone, where a title above says the same", () => {
    render(
      <SegmentedControl
        label="Theme"
        labelHidden
        value="light"
        options={OPTIONS}
        onValueChange={() => {}}
      />,
    );
    expect(screen.getByRole("radiogroup", { name: "Theme" })).not.toBeNull();
    expect(screen.getByText("Theme").className).toBe("sr-only");
  });

  it("draws its choices smaller at size sm, as tall as a toolbar's buttons", () => {
    render(
      <SegmentedControl
        label="View"
        labelHidden
        size="sm"
        value="light"
        options={OPTIONS}
        onValueChange={() => {}}
      />,
    );
    const choice = radio("Light").closest("label");
    expect(choice?.className).toContain("min-h-7");
    expect(choice?.className).not.toContain("min-h-10");
  });
});
