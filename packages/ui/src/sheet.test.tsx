// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Sheet, useSheet } from "./sheet.tsx";

function Example() {
  const sheet = useSheet();
  return (
    <>
      <button type="button" onClick={() => sheet.setOpen(true)}>
        Menu
      </button>
      <Sheet value={sheet} title="Settings" closeLabel="Close">
        <button type="button">Inside</button>
      </Sheet>
    </>
  );
}

const sheet = () => screen.queryByRole("dialog", { name: "Settings" });

describe("Sheet", () => {
  it("shows nothing until opened, then a modal dialog named by its title", async () => {
    const user = userEvent.setup();
    render(<Example />);
    expect(sheet()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Menu" }));
    expect(sheet()?.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByRole("button", { name: "Inside" })).not.toBeNull();
  });

  it("closes from its close button, giving focus back to what opened it", async () => {
    const user = userEvent.setup();
    render(<Example />);
    const opener = screen.getByRole("button", { name: "Menu" });
    await user.click(opener);
    // Zag traps focus a frame after the sheet opens; until then, there is no trap to give it back.
    await waitFor(() => expect(sheet()?.contains(document.activeElement)).toBe(true));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sheet()).toBeNull());
    // And gives it back a frame after the sheet leaves.
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("leaves being open to an app that holds it, telling it once of each change", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    function Held({ open }: { open: boolean }) {
      const held = useSheet({ open, onOpenChange });
      return (
        <>
          <button type="button" onClick={() => held.setOpen(false)}>
            Shut
          </button>
          <Sheet value={held} title="Settings" closeLabel="Close">
            Words
          </Sheet>
        </>
      );
    }
    const { rerender } = render(<Held open={false} />);
    await user.click(screen.getByRole("button", { name: "Shut" }));
    expect(onOpenChange).not.toHaveBeenCalled();
    rerender(<Held open />);
    await user.click(await screen.findByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith({ open: false });
    expect(sheet()).not.toBeNull();
  });
});
