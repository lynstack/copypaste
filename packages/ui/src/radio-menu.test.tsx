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

function Example({
  onChange,
  focusAfterChoice,
}: {
  onChange: (value: "a" | "b") => void;
  focusAfterChoice?: () => HTMLElement | null;
}) {
  const [value, setValue] = useState<"a" | "b">("a");
  return (
    <RadioMenu
      focusAfterChoice={focusAfterChoice}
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

  it("returns focus to its button once a choice closes it", async () => {
    const user = userEvent.setup();
    render(<Example onChange={() => {}} />);
    const button = screen.getByRole("button", { name: "Open" });
    await user.click(button);
    await user.click(screen.getByRole("menuitemradio", { name: "Second" }));
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("hands focus to what a choice applies to, but to its button when closed without one", async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="Text" />
        <Example onChange={() => {}} focusAfterChoice={() => screen.getByLabelText("Text")} />
      </>,
    );
    const button = screen.getByRole("button", { name: "Open" });
    await user.click(button);
    await user.click(screen.getByRole("menuitemradio", { name: "Second" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Text")));

    // A choice made the time before hands nothing over now.
    await user.click(button);
    await waitFor(() => expect(document.activeElement).toBe(menu()));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(menu()).toBeNull());
    expect(document.activeElement).toBe(button);
  });
});
