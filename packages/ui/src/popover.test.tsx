// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Popover } from "./popover.tsx";

const panel = () => screen.queryByRole("dialog", { name: "Options" });

describe("Popover", () => {
  it("opens from the button it makes, named and dressed as told, and holds itself open", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Popover
        label="Options"
        trigger="⋯"
        triggerLabel="More"
        triggerClassName="button"
        onOpenChange={onOpenChange}
      >
        <button type="button">Inside</button>
      </Popover>,
    );
    const button = screen.getByRole("button", { name: "More" });
    expect(button.className).toBe("button");
    await user.click(button);
    expect(panel()?.contains(screen.getByRole("button", { name: "Inside" }))).toBe(true);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it("opens from a button of the app's own, only when the app says so", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const page = (open: boolean) => (
      <Popover
        label="Options"
        button={<button type="button">Own</button>}
        open={open}
        onOpenChange={onOpenChange}
      >
        Words
      </Popover>
    );
    const { rerender } = render(page(false));
    await user.click(screen.getByRole("button", { name: "Own" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(true);
    expect(panel()).toBeNull();
    rerender(page(true));
    await waitFor(() => expect(panel()?.textContent).toBe("Words"));
  });
});
