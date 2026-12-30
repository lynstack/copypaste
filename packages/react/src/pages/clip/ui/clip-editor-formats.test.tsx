// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { EditorView } from "@codemirror/view";
import { defined } from "@copypaste/vitest-config";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { iconButtonVariants } from "#/shared/ui";
import {
  editorField,
  eventually,
  openTab,
  selectIn,
  setupClipEditorTests,
  setupUser,
} from "../test/clip-editor-tabs";
import { clipFixture, world } from "../test/fake-world";

setupClipEditorTests();

const formatting = () => screen.queryAllByRole("toolbar", { name: "Formatting" });
const bold = () => screen.getByRole("button", { name: "Bold" });
/** Presses a menu's `button` once the menu it opened before is gone, a frame after a choice. */
async function pressOnceClosed(user: ReturnType<typeof setupUser>, button: HTMLElement) {
  await eventually(() => expect(screen.queryByRole("menu")).toBeNull());
  await user.click(button);
}

/** The keys the tooltip of a format's button shows while the button is pointed at. */
async function keysShown(button: HTMLElement) {
  const user = setupUser();
  await user.hover(button);
  const tooltip = await eventually(() =>
    defined(document.querySelector("[data-scope=tooltip][data-part=content]") ?? undefined),
  );
  const keys = Array.from(tooltip.querySelectorAll("kbd"), (key) => key.textContent);
  await user.unhover(button);
  await eventually(() =>
    expect(document.querySelector("[data-scope=tooltip][data-part=content]")).toBeNull(),
  );
  return keys;
}

describe("ClipEditor's formats", () => {
  it("formats the text from the toolbar, its button pressed while the caret is in the format", async () => {
    world.clip = clipFixture({ content: "say hi" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("say hi"));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 5, 5);
    expect(bold().getAttribute("aria-pressed")).toBe("false");

    await setupUser().click(bold());
    expect(a.text()).toBe("say **hi**");
    expect(bold().getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(field);

    selectIn(field, 1, 1);
    expect(bold().getAttribute("aria-pressed")).toBe("false");
  });

  it("shows a format pressed while it waits for text, which it writes nothing for", async () => {
    world.clip = clipFixture({ content: "say " });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("say "));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 4, 4);
    const user = setupUser();
    await user.click(bold());
    expect(a.text()).toBe("say ");
    expect(bold().getAttribute("aria-pressed")).toBe("true");
    await user.click(bold());
    expect(bold().getAttribute("aria-pressed")).toBe("false");
  });

  it("formats code too, a code block's button pressed in one", async () => {
    world.clip = clipFixture({ content: "say hi\n```\ncode\n```" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("say hi\n```\ncode\n```"));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 13, 13);
    const codeBlock = screen.getByRole("button", { name: "Code block" });
    expect(codeBlock.getAttribute("aria-pressed")).toBe("true");

    await setupUser().click(bold());
    expect(a.text()).toBe("say hi\n```\n**code**\n```");
  });

  it("lists the buttons in the order of Obsidian's toolbar, a code block's and a table's last, then More", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const names = within(defined(formatting()[0]))
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
    expect(names).toEqual([
      "Undo",
      "Redo",
      "Heading",
      "Bold",
      "Italic",
      "Strikethrough",
      "Inline code",
      "Quote",
      "Link",
      "Bulleted list",
      "Numbered list",
      "To-do list",
      "Indent list item",
      "Unindent list item",
      "Code block",
      "Insert table",
      // Below `xl` it holds the last four, which a style hides there.
      "More formats",
    ]);
  });

  it("offers the last buttons from More, as narrower toolbars hide them", async () => {
    world.clip = clipFixture({ content: "- a\n- b" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("- a\n- b"));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 7, 7);
    const user = setupUser();
    const more = screen.getByRole("button", { name: "More formats" });
    const openMore = () => pressOnceClosed(user, more);
    expect(more.className).toBe(iconButtonVariants({ size: "xs", variant: "ghost" }));
    const choose = async (name: string) => {
      await openMore();
      const menu = await screen.findByRole("menu");
      return { menu, item: within(menu).getByRole("menuitem", { name }) };
    };
    const { menu, item: indent } = await choose("Indent list item");
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => [item.textContent, item.getAttribute("aria-disabled")])).toEqual([
      ["Indent list item", null],
      // A first-level item has nothing to unindent.
      ["Unindent list item", "true"],
      ["Code block", null],
      ["Insert table", null],
    ]);
    await user.click(indent);
    expect(a.text()).toBe("- a\n\t- b");
    await eventually(() => expect(document.activeElement).toBe(field));

    await user.click((await choose("Code block")).item);
    // As the toolbar's button does: the line goes into a block of its own.
    expect(a.text()).toBe("- a\n```\n\t- b\n```");
    expect(more.className).toBe(iconButtonVariants({ size: "xs", variant: "active" }));
  });

  it("inserts a table from More, then opens the table's menu from it at its button", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 5, 5);
    const user = setupUser();
    const more = screen.getByRole("button", { name: "More formats" });
    await user.click(more);
    await user.click(await screen.findByRole("menuitem", { name: "Insert table" }));
    expect(a.text()).toBe("hello\n\n|     |     |\n| --- | --- |\n|     |     |\n");
    expect(more.className).toBe(iconButtonVariants({ size: "xs", variant: "active" }));

    await pressOnceClosed(user, more);
    await user.click(await screen.findByRole("menuitem", { name: "Table" }));
    const menu = await screen.findByRole("menu", { name: "Table" });
    within(menu).getByRole("menuitem", { name: "Row" });
  });

  it("undoes and redoes, and nests a list item, from the toolbar", async () => {
    world.clip = clipFixture({ content: "- a\n- b" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("- a\n- b"));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 7, 7);
    const user = setupUser();
    const press = (name: string) => user.click(screen.getByRole("button", { name }));

    await press("Indent list item");
    expect(a.text()).toBe("- a\n\t- b");
    await press("Unindent list item");
    expect(a.text()).toBe("- a\n- b");
    await press("Bold");
    expect(a.text()).toBe("- a\n- **b**");
    await press("Undo");
    expect(a.text()).toBe("- a\n- b");
    await press("Redo");
    expect(a.text()).toBe("- a\n- **b**");
    expect(document.activeElement).toBe(field);
  });

  it("disables an edit while it has nothing to do, still reachable and keeping focus in the text", async () => {
    world.clip = clipFixture({ content: "say\n- a\n- b" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("say\n- a\n- b"));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 1, 1);
    const user = setupUser();
    const button = (name: string) => screen.getByRole("button", { name });
    const disabled = (name: string) => button(name).getAttribute("aria-disabled") === "true";
    const EDITS = ["Undo", "Redo", "Indent list item", "Unindent list item"];
    // Nothing typed yet, in a paragraph.
    expect(EDITS.map(disabled)).toEqual([true, true, true, true]);
    // Reachable, as a toolbar's disabled buttons are.
    expect(button("Undo").hasAttribute("disabled")).toBe(false);

    // A press does nothing, and neither it nor one beside the icon takes focus from the text.
    await user.click(button("Indent list item"));
    await user.click(button("Undo"));
    expect(a.text()).toBe("say\n- a\n- b");
    const wrapper = defined(button("Undo").parentElement ?? undefined);
    expect(fireEvent.pointerDown(wrapper)).toBe(false);
    expect(fireEvent.mouseDown(wrapper)).toBe(false);

    // On the list's second item: it can nest, with no level to leave.
    selectIn(field, 11, 11);
    expect(EDITS.map(disabled)).toEqual([true, true, false, true]);
    await user.click(button("Indent list item"));
    expect(a.text()).toBe("say\n- a\n\t- b");
    // Nested, with no item before it: it can only move back out. The edit can be undone.
    expect(EDITS.map(disabled)).toEqual([false, true, true, false]);

    await user.click(button("Undo"));
    expect(a.text()).toBe("say\n- a\n- b");
    expect(EDITS.map(disabled)).toEqual([true, false, false, true]);
    await user.click(button("Redo"));
    expect(a.text()).toBe("say\n- a\n\t- b");
    expect(EDITS.map(disabled)).toEqual([false, true, true, false]);
    // A format's button is never disabled.
    expect(bold().hasAttribute("aria-disabled")).toBe(false);
  });

  it("sets a heading's level from a menu, the selection's level checked in it", async () => {
    world.clip = clipFixture({ content: "## say hi" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("## say hi"));
    const field = editorField(document.body);
    act(() => field.focus());
    selectIn(field, 5, 5);
    const user = setupUser();

    await user.click(screen.getByRole("button", { name: "Heading" }));
    const menu = await screen.findByRole("menu");
    const levels = within(menu).getAllByRole("menuitemradio");
    expect(levels.map((level) => level.textContent)).toEqual([
      "No heading",
      "Heading 1",
      "Heading 2",
      "Heading 3",
      "Heading 4",
      "Heading 5",
      "Heading 6",
    ]);
    expect(levels.map((level) => level.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "true",
      "false",
      "false",
      "false",
      "false",
    ]);
    await user.click(within(menu).getByRole("menuitemradio", { name: "Heading 4" }));
    expect(a.text()).toBe("#### say hi");
    await eventually(() => expect(document.activeElement).toBe(field));
  });

  it("names each button's shortcut", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(bold().getAttribute("aria-keyshortcuts")).toBe("Control+b");
    expect(await keysShown(bold())).toEqual(["Ctrl", "B"]);
    const codeBlock = screen.getByRole("button", { name: "Code block" });
    expect(await keysShown(codeBlock)).toEqual(["Ctrl", "Alt", "C"]);
    expect(codeBlock.getAttribute("aria-keyshortcuts")).toBe("Control+Alt+c");
    expect(await keysShown(screen.getByRole("button", { name: "Undo" }))).toEqual(["Ctrl", "Z"]);
    // A named key reads as it is.
    const outdent = screen.getByRole("button", { name: "Unindent list item" });
    expect(await keysShown(outdent)).toEqual(["Shift", "Tab"]);
    expect(outdent.getAttribute("aria-keyshortcuts")).toBe("Shift+Tab");
  });

  it("names each button's shortcut as an Apple keyboard spells it", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(bold().getAttribute("aria-keyshortcuts")).toBe("Meta+b");
    expect(await keysShown(bold())).toEqual(["⌘", "B"]);
    // In the order Apple's menus list modifiers: ⌥, ⇧, then ⌘.
    const shown = async (name: string) => keysShown(screen.getByRole("button", { name }));
    expect(await shown("Strikethrough")).toEqual(["⇧", "⌘", "X"]);
    expect(await shown("Code block")).toEqual(["⌥", "⌘", "C"]);
    expect(await shown("Redo")).toEqual(["⇧", "⌘", "Z"]);
    expect(await shown("Indent list item")).toEqual(["Tab"]);
  });

  it("offers no formats once the text can't change", async () => {
    // Expiring soon, so the page checks with the server, which says it expired.
    world.clip = clipFixture({ expiresAt: new Date(Date.now() + 1_000).toISOString() });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(formatting()).toHaveLength(1);
    world.clip = null;
    await a.findText(/this clip has expired/i);
    expect(formatting()).toHaveLength(0);
  });

  it("puts the formats over a touch screen's keyboard while the text holds focus", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(formatting()).toHaveLength(1);
    // The keyboard covers the bottom 300 px: the row sits on it.
    vi.stubGlobal("visualViewport", {
      height: window.innerHeight - 300,
      offsetTop: 0,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    a.focus();
    expect(formatting()).toHaveLength(2);
    const placed = formatting()[1]?.parentElement;
    expect(placed?.style.bottom).toBe("300px");
    // The keyboard covers the home indicator: no room is left for it.
    expect(placed?.style.paddingBottom).toBe("");
    // A press on the row keeps focus in the text, so the keyboard stays open.
    const row = within(formatting()[1] as HTMLElement);
    const press = row.getByRole("button", { name: "Bold" });
    expect(fireEvent.pointerDown(press)).toBe(false);
    expect(fireEvent.mouseDown(press)).toBe(false);
    a.select(0, 5);
    await setupUser().click(press);
    expect(a.text()).toBe("**hello**");
    expect(document.activeElement).toBe(a.field());
    a.blur();
    expect(formatting()).toHaveLength(1);
  });

  it("shows a heading's levels in the row over the keyboard, in the buttons' place", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    world.clip = clipFixture({ content: "## say hi" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("## say hi"));
    a.focus();
    a.select(5, 5);
    const row = () => within(defined(formatting()[1]));
    const user = setupUser();
    const heading = () => row().getByRole("button", { name: "Heading" });
    expect(heading().getAttribute("aria-pressed")).toBe("true");
    expect(heading().getAttribute("aria-expanded")).toBe("false");
    // A press keeps focus in the text, so the keyboard stays open.
    expect(fireEvent.pointerDown(heading())).toBe(false);

    await user.click(heading());
    expect(heading().getAttribute("aria-expanded")).toBe("true");
    expect(heading().getAttribute("aria-pressed")).toBe("true");
    expect(row().queryByRole("button", { name: "Bold" })).toBeNull();
    const levels = () => within(row().getByRole("group", { name: "Heading level" }));
    expect(
      levels()
        .getAllByRole("button")
        .map((level) => [level.textContent, level.getAttribute("aria-pressed")]),
    ).toEqual([
      ["No heading", "false"],
      ["Heading 1", "false"],
      ["Heading 2", "true"],
      ["Heading 3", "false"],
      ["Heading 4", "false"],
      ["Heading 5", "false"],
      ["Heading 6", "false"],
    ]);
    const third = levels().getByRole("button", { name: "Heading 3" });
    expect(fireEvent.pointerDown(third)).toBe(false);
    expect(fireEvent.mouseDown(third)).toBe(false);
    await user.click(third);
    expect(a.text()).toBe("### say hi");
    expect(document.activeElement).toBe(a.field());
    // The buttons are back.
    row().getByRole("button", { name: "Bold" });

    await user.click(heading());
    await user.click(heading());
    row().getByRole("button", { name: "Bold" });
    expect(a.text()).toBe("### say hi");

    // On text that is no heading, the button shows as off, its levels open or not.
    await user.click(heading());
    await user.click(levels().getByRole("button", { name: "No heading" }));
    expect(a.text()).toBe("say hi");
    expect(heading().getAttribute("aria-pressed")).toBe("false");
    await user.click(heading());
    expect(heading().getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps the caret above the row, which covers the window from its top down", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const view = defined(EditorView.findFromDOM(a.field()) ?? undefined);
    const covered = () =>
      view.state.facet(EditorView.scrollMargins).map((margin) => margin(view)?.bottom);
    expect(covered()).toContain(0);
    a.focus();
    const row = defined(formatting()[1]?.parentElement ?? undefined);
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ y: window.innerHeight - 345, height: 45 }),
    );
    expect(covered()).toContain(345);
  });

  it("keeps the caret under the toolbar and over the line under the text, where each sticks", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    const view = defined(EditorView.findFromDOM(a.field()) ?? undefined);
    const covered = () => view.state.facet(EditorView.scrollMargins).map((margin) => margin(view));
    expect(covered()).toContainEqual({ top: 0, bottom: 0 });

    const toolbar = defined(formatting()[0]?.parentElement ?? undefined);
    const line = defined(
      screen.getByText("5 characters").parentElement?.parentElement ?? undefined,
    );
    vi.spyOn(toolbar, "offsetHeight", "get").mockReturnValue(41);
    vi.spyOn(line, "offsetHeight", "get").mockReturnValue(28);
    expect(covered()).toContainEqual({ top: 41, bottom: 28 });
    // Over the bottom bar too, which the line sticks above.
    line.style.bottom = "65px";
    expect(covered()).toContainEqual({ top: 41, bottom: 93 });
  });

  it("puts the keyboard away from the row's end, which brings the bottom bar back", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.focus();
    const hide = screen.getByRole("button", { name: "Hide keyboard" });
    // Outside the buttons that scroll, so it stays in reach.
    expect(formatting()[1]?.contains(hide)).toBe(false);
    await setupUser().click(hide);
    expect(document.activeElement).not.toBe(a.field());
    expect(formatting()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Hide keyboard" })).toBeNull();
    expect(a.text()).toBe("hello");
  });

  it("moves the row as the keyboard opens, scrolls and closes", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const listeners = new Map<string, () => void>();
    const viewport = {
      height: window.innerHeight,
      offsetTop: 0,
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    vi.stubGlobal("visualViewport", viewport);
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.focus();
    const placed = () => formatting()[1]?.parentElement?.style.bottom;
    expect(placed()).toBe("0px");
    // [what the viewport does, its height and its top, where the row sits]
    for (const [event, height, offsetTop, bottom] of [
      ["resize", window.innerHeight - 300, 0, "300px"],
      // Scrolled 100 px into the page under the keyboard: the keyboard still covers 300 px.
      ["scroll", window.innerHeight - 300, 100, "200px"],
      // Taller than the window, as a zoomed-out page reads: never below the window's bottom.
      ["resize", window.innerHeight + 50, 0, "0px"],
    ] as const) {
      viewport.height = height;
      viewport.offsetTop = offsetTop;
      act(() => listeners.get(event)?.());
      expect(placed()).toBe(bottom);
    }
    a.blur();
    expect(listeners.size).toBe(0);
  });

  it("leaves room for the home indicator under the row with no keyboard open", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.focus();
    const placed = formatting()[1]?.parentElement;
    expect(placed?.style.bottom).toBe("0px");
    expect(placed?.style.paddingBottom).toBe("env(safe-area-inset-bottom)");
  });

  it("moves the formats off the keyboard once the screen stops being worked by touch", async () => {
    const listeners = new Set<(event: Event) => void>();
    let touch = true;
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return touch && query === "(pointer: coarse)";
      },
      addEventListener: (type: string, listener: (event: Event) => void) => {
        if (type === "change") listeners.add(listener);
      },
      removeEventListener: (type: string, listener: (event: Event) => void) => {
        if (type === "change") listeners.delete(listener);
      },
    }));
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    a.focus();
    expect(formatting()).toHaveLength(2);
    touch = false;
    act(() => {
      for (const listener of listeners)
        listener(Object.assign(new Event("change"), { matches: false }));
    });
    expect(formatting()).toHaveLength(1);
  });
});
