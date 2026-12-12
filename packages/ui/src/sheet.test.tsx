// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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

  it("closes on Escape", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "Menu" }));
    await waitFor(() => expect(sheet()?.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(sheet()).toBeNull());
  });

  it("keeps its title in place while its body scrolls, edged once it has, afresh each time it opens", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "Menu" }));
    const title = screen.getByRole("heading", { name: "Settings" });
    const line = title.parentElement;
    const body = screen.getByRole("button", { name: "Inside" }).parentElement;
    expect(line?.contains(body ?? null)).toBe(false);
    expect(line?.className).toContain("shadow-none");
    act(() => {
      if (body) body.scrollTop = 40;
      body?.dispatchEvent(new Event("scroll"));
    });
    expect(line?.className).toContain("shadow-sm");

    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(sheet()).toBeNull());
    await user.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("heading", { name: "Settings" }).parentElement?.className).toContain(
      "shadow-none",
    );
  });
});
