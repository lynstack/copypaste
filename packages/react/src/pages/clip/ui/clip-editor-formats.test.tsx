// @vitest-environment jsdom
import "../test/mock-clip-modules";
import { EditorView } from "@codemirror/view";
import { defined } from "@copypaste/vitest-config";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
/** The tooltip a format's button shows, from the wrapper that holds it. */
const tooltip = (button: HTMLElement) => button.parentElement?.getAttribute("title");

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

  it("disables the formats the caret's place can't take, a code block's own button aside", async () => {
    world.clip = clipFixture({ content: "say hi\n```\ncode\n```" });
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("say hi\n```\ncode\n```"));
    const field = editorField(document.body);
    act(() => field.focus());
    const codeBlock = () => screen.getByRole("button", { name: "Code block" });
    selectIn(field, 13, 13);
    expect(bold().getAttribute("aria-disabled")).toBe("true");
    expect(codeBlock().getAttribute("aria-disabled")).toBeNull();
    expect(codeBlock().getAttribute("aria-pressed")).toBe("true");

    await setupUser().click(bold());
    expect(a.text()).toBe("say hi\n```\ncode\n```");

    selectIn(field, 1, 1);
    expect(bold().getAttribute("aria-disabled")).toBeNull();
  });

  it("names each button's shortcut", async () => {
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(bold().getAttribute("aria-keyshortcuts")).toBe("Control+b");
    expect(tooltip(bold())).toBe("Bold (Ctrl+B)");
    const heading = screen.getByRole("button", { name: "Heading" });
    expect(tooltip(heading)).toBe("Heading (Ctrl+Alt+1)");
    expect(heading.getAttribute("aria-keyshortcuts")).toBe("Control+Alt+1");
    // On the button, the tooltip would be read after its name, repeating it.
    expect(bold().getAttribute("title")).toBeNull();
  });

  it("names each button's shortcut as an Apple keyboard spells it", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");
    const a = openTab();
    await eventually(() => expect(a.text()).toBe("hello"));
    expect(bold().getAttribute("aria-keyshortcuts")).toBe("Meta+b");
    expect(tooltip(bold())).toBe("Bold (⌘B)");
    // In the order Apple's menus list modifiers: ⌥, ⇧, then ⌘.
    expect(tooltip(screen.getByRole("button", { name: "Strikethrough" }))).toBe(
      "Strikethrough (⇧⌘X)",
    );
    expect(tooltip(screen.getByRole("button", { name: "Heading" }))).toBe("Heading (⌥⌘1)");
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
