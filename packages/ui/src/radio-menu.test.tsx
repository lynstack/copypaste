// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { RadioMenu } from "./radio-menu.tsx";

const OPTIONS = [
  { value: "a", label: "First" },
  { value: "b", label: "Second" },
] as const;

function Example({ onChange }: { onChange: (value: "a" | "b") => void }) {
  const [value, setValue] = useState<"a" | "b">("a");
  return (
    <RadioMenu
      label="Choices"
      trigger="Open"
      triggerClassName="button"
      value={value}
      options={OPTIONS}
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const menu = () => screen.queryByRole("menu");

describe("RadioMenu", () => {
  it("marks the value chosen, and on another choice tells it and closes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Example onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    screen.getByRole("group", { name: "Choices" });
    expect(screen.getByRole("menuitemradio", { name: "First" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    await user.click(screen.getByRole("menuitemradio", { name: "Second" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("b");
    await waitFor(() => expect(menu()).toBeNull());
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("menuitemradio", { name: "Second" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("chooses nothing as the arrow keys move through it", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Example onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await waitFor(() => expect(document.activeElement).toBe(menu()));
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
    expect(onChange).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });
});
