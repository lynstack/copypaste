// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Popover } from "./popover.tsx";

function Example({
  onOpenChange,
  onEscapeKeyDown,
  initialFocusEl,
}: {
  onOpenChange?: (open: boolean) => void;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  initialFocusEl?: () => HTMLElement | null;
}) {
  return (
    <>
      <Popover
        label="Options"
        trigger="Open"
        triggerClassName="button"
        onOpenChange={onOpenChange}
        onEscapeKeyDown={onEscapeKeyDown}
        initialFocusEl={initialFocusEl}
      >
        <p>Panel words</p>
        <button type="button">Inside</button>
        <button type="button">Second</button>
      </Popover>
      <button type="button">Outside</button>
    </>
  );
}

const panel = () => screen.queryByRole("dialog", { name: "Options" });

/** Opens the panel and waits until it holds focus, as it does once it's ready for keys. */
async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(panel()?.contains(document.activeElement)).toBe(true));
}

describe("Popover", () => {
  it("shows its named panel, controlled by its button, only while open", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<Example onOpenChange={onOpenChange} />);
    const button = screen.getByRole("button", { name: "Open" });
    expect(panel()).toBeNull();
    await user.click(button);
    expect(panel()).not.toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-controls")).toBe(panel()?.id);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it.each([
    ["stays open on Escape that its handler keeps for itself", true],
    ["closes on Escape its handler lets through", false],
  ])("%s", async (_, keeps) => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onEscapeKeyDown = vi.fn((event: KeyboardEvent) => {
      if (keeps) event.preventDefault();
    });
    render(<Example onOpenChange={onOpenChange} onEscapeKeyDown={onEscapeKeyDown} />);
    await openPanel(user);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(onEscapeKeyDown).toHaveBeenCalledOnce());
    // Ark asks to close in the same keydown that called the handler, or never.
    expect(onOpenChange.mock.calls.some(([open]) => open === false)).toBe(!keeps);
  });

  it("stays open on a press inside it", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(screen.getByText("Panel words"));
    await user.click(screen.getByRole("button", { name: "Inside" }));
    expect(panel()).not.toBeNull();
  });

  it("closes on Escape with focus back on its button, and on a press outside", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await openPanel(user);
    await user.click(screen.getByRole("button", { name: "Inside" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(panel()).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open" }));

    await openPanel(user);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
    await user.click(screen.getByRole("button", { name: "Outside" }));
    await waitFor(() => expect(panel()).toBeNull());
  });

  it("gives focus to the control it is told to as it opens, else to its first", async () => {
    // A box, as a browser gives: jsdom gives none, so no control would count as one to focus.
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1);
    const user = userEvent.setup();
    let told: string | null = "Second";
    render(
      <Example
        initialFocusEl={() =>
          told === null ? null : screen.getByRole("button", { name: told, hidden: true })
        }
      />,
    );
    await openPanel(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Second" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(panel()).toBeNull());
    told = null;
    await openPanel(user);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Inside" }));
  });
});
