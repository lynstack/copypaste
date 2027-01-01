// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { DeleteClip } from "./delete-clip";
import { PANEL_ROW } from "./panel-rows";

const ASKED = MESSAGES.en.clip.editor.deleteConfirm;
const line = () => screen.getByRole("button", { name: /^Delete clip\s*For everyone/ });
const confirm = () => screen.getByRole("button", { name: "Delete clip" });
const cancelButton = () => screen.getByRole("button", { name: "Cancel" });

/** The row in a panel that holds which row is open, as the clip's does. */
function setup(onDelete: () => Promise<unknown> = vi.fn(async () => {})) {
  const opened = vi.fn();
  function Panel() {
    const [open, setOpen] = useState<string | null>(null);
    const change = (row: string | null) => {
      opened(row);
      setOpen(row);
    };
    return (
      <>
        <button type="button" onClick={() => setOpen(PANEL_ROW.devices)}>
          Open another row
        </button>
        <DeleteClip onDelete={onDelete} openRow={open} onOpenRowChange={change} />
      </>
    );
  }
  render(<Panel />);
  return { user: userEvent.setup(), opened };
}

/** Ends `element`'s animation, by both names React may listen for: jsdom has no AnimationEvent. */
const slid = (element: HTMLElement) => {
  for (const type of ["animationend", "webkitAnimationEnd"])
    fireEvent(element, new Event(type, { bubbles: true }));
};

describe("DeleteClip", () => {
  it("says first what deleting does, and deletes once confirmed", async () => {
    const onDelete = vi.fn(async () => {});
    const { user } = setup(onDelete);
    expect(screen.queryByText(ASKED)).toBeNull();
    await user.click(line());
    screen.getByText(ASKED);
    expect(line().getAttribute("aria-expanded")).toBe("true");
    // Not on the button that deletes: a second Enter closes the row again.
    expect(document.activeElement).toBe(line());
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(confirm());
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("scrolls what it opened on into view once it has slid open, and nothing as it closes", async () => {
    const scrolled = vi.fn();
    // jsdom lays nothing out, so it has none of its own.
    Object.assign(HTMLElement.prototype, { scrollIntoView: scrolled });
    onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"));
    const { user } = setup();
    await user.click(line());
    const region = screen.getByRole("region", { name: /^Delete clip/ });
    slid(confirm());
    expect(scrolled).not.toHaveBeenCalled();
    slid(region);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "smooth" });
    await user.click(cancelButton());
    slid(region);
    expect(scrolled).toHaveBeenCalledOnce();
  });

  it("closes as another of the panel's rows opens", async () => {
    const { user } = setup();
    await user.click(line());
    await user.click(screen.getByRole("button", { name: "Open another row" }));
    await waitFor(() => expect(screen.queryByText(ASKED)).toBeNull());
  });

  it("deletes once and stays open while the clip is being deleted, to answer again if it isn't", async () => {
    let finish!: () => void;
    const onDelete = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { user } = setup(onDelete);
    await user.click(line());
    await user.click(confirm());
    expect(cancelButton().getAttribute("aria-disabled")).toBe("true");
    await user.click(cancelButton());
    await user.click(confirm());
    await user.keyboard("{Escape}");
    await user.click(line());
    screen.getByText(ASKED);
    expect(onDelete).toHaveBeenCalledOnce();

    await act(async () => finish());
    expect(confirm().getAttribute("aria-disabled")).toBeNull();
    await user.click(confirm());
    expect(onDelete).toHaveBeenCalledTimes(2);
    await act(async () => finish());
  });

  it.each([
    ["its Cancel", (user: ReturnType<typeof userEvent.setup>) => user.click(cancelButton())],
    ["Escape on its line", (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}")],
    [
      "Escape on a button it opened on",
      async (user: ReturnType<typeof userEvent.setup>) => {
        await user.tab();
        expect(document.activeElement).toBe(cancelButton());
        await user.keyboard("{Escape}");
      },
    ],
  ])("deletes nothing when canceled by %s, its line taking focus", async (_, cancel) => {
    const onDelete = vi.fn(async () => {});
    const { user, opened } = setup(onDelete);
    await user.click(line());
    await cancel(user);
    expect(opened).toHaveBeenLastCalledWith(null);
    await waitFor(() => expect(screen.queryByText(ASKED)).toBeNull());
    expect(onDelete).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(line());
  });
});
