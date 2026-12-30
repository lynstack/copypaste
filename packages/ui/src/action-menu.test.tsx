// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ActionMenu, MENU_SEPARATOR, type MenuEntry } from "./action-menu.tsx";

type Action = "copy" | "cut" | "up" | "down";

const ENTRIES: readonly MenuEntry<Action>[] = [
  { value: "copy", label: "Copy" },
  { value: "cut", label: "Cut", disabled: true },
  MENU_SEPARATOR,
  {
    label: "Move",
    entries: [{ value: "up", label: "Up" }, MENU_SEPARATOR, { value: "down", label: "Down" }],
  },
];

const TRIGGER = { content: "Open", className: "button" };
const menus = () => screen.queryAllByRole("menu");
const text = () => screen.getByLabelText("Text");

function Pointed({ onAction }: { onAction: (action: Action) => void }) {
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <input aria-label="Text" />
      <button type="button" onClick={() => setPoint({ x: 10, y: 20 })}>
        Ask
      </button>
      <ActionMenu
        label="Actions"
        entries={ENTRIES}
        onAction={onAction}
        point={point}
        onClose={() => setPoint(null)}
        focusAfterAction={text}
      />
    </>
  );
}

describe("ActionMenu", () => {
  it("opens from its button, named, and on a choice tells it and closes", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(<ActionMenu entries={ENTRIES} onAction={onAction} trigger={TRIGGER} />);
    expect(menus()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Open" }));
    screen.getByRole("menu", { name: "Open" });
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    await user.click(screen.getByRole("menuitem", { name: "Copy" }));
    expect(onAction).toHaveBeenCalledExactlyOnceWith("copy");
    await waitFor(() => expect(menus()).toEqual([]));
  });

  it("names a button that shows no words", async () => {
    render(
      <ActionMenu entries={ENTRIES} onAction={() => {}} trigger={{ ...TRIGGER, label: "More" }} />,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "More" }));
    screen.getByRole("menu", { name: "More" });
  });

  it("opens a menu of more beside an entry, whose choice closes both", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(<ActionMenu entries={ENTRIES} onAction={onAction} trigger={TRIGGER} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.queryByRole("menuitem", { name: "Down" })).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Move" }));
    await user.click(await screen.findByRole("menuitem", { name: "Down" }));
    expect(onAction).toHaveBeenCalledExactlyOnceWith("down");
    await waitFor(() => expect(menus()).toEqual([]));
  });

  it("returns focus to its button when closed without a choice, and hands it over after one", async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="Text" />
        <ActionMenu
          entries={ENTRIES}
          onAction={() => {}}
          trigger={TRIGGER}
          focusAfterAction={text}
        />
      </>,
    );
    const button = screen.getByRole("button", { name: "Open" });
    await user.click(button);
    await user.click(screen.getByRole("menuitem", { name: "Copy" }));
    await waitFor(() => expect(document.activeElement).toBe(text()));

    // A choice made the time before hands nothing over now.
    await user.click(button);
    await waitFor(() => expect(document.activeElement).toBe(menus()[0]));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(menus()).toEqual([]));
    expect(document.activeElement).toBe(button);
  });

  it("opened from its button, says when it closes and not when it opens", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <ActionMenu entries={ENTRIES} onAction={() => {}} trigger={TRIGGER} onClose={onClose} />,
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    await waitFor(() => expect(document.activeElement).toBe(menus()[0]));
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("opens with no button while it has a point, and says when it closes", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(<Pointed onAction={onAction} />);
    expect(menus()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByRole("menu", { name: "Actions" });
    await user.click(await screen.findByRole("menuitem", { name: "Copy" }));
    expect(onAction).toHaveBeenCalledExactlyOnceWith("copy");
    await waitFor(() => expect(menus()).toEqual([]));
    await waitFor(() => expect(document.activeElement).toBe(text()));
  });

  it("hands focus over when a menu with no button closes without a choice", async () => {
    const user = userEvent.setup();
    render(<Pointed onAction={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByRole("menu", { name: "Actions" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(menus()).toEqual([]));
    await waitFor(() => expect(document.activeElement).toBe(text()));
  });

  it("gives focus back to its button after an action with nowhere else for it to go", async () => {
    const user = userEvent.setup();
    render(<ActionMenu entries={ENTRIES} onAction={() => {}} trigger={TRIGGER} />);
    const button = screen.getByRole("button", { name: "Open" });
    await user.click(button);
    await user.click(screen.getByRole("menuitem", { name: "Copy" }));
    await waitFor(() => expect(document.activeElement).toBe(button));
  });
});
