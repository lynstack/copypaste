// @vitest-environment jsdom
import { EditorView } from "@codemirror/view";
import { stopDate } from "@copypaste/vitest-config";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { LocaleProvider, MESSAGES } from "#/shared/i18n";
import type { EditorCommand } from "./editor-commands";
import { MarkdownEditor, type EditorText, type TextSource } from "./markdown-editor";

// The tests read what is drawn of the parsed text, so it is parsed however slow the machine.
beforeEach(() => stopDate());

type Props = ComponentProps<typeof MarkdownEditor>;

/** Origin of changes made to the text by something other than the editor. */
const ELSEWHERE = "elsewhere";

/** A shared text holding `value`, whose undo tracks only the editor's edits. */
function sharedText(value: string): EditorText {
  const text = new Y.Doc().getText("text");
  text.insert(0, value);
  return { text, undoManager: new Y.UndoManager(text, { trackedOrigins: new Set() }) };
}

/** A source of shared texts, starting with one holding `value`, that `replace` swaps. */
function textSource(value: string): TextSource & { replace: (next: EditorText) => void } {
  let current = sharedText(value);
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    replace: (next: EditorText) => {
      current = next;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

/** Changes the shared text as another device does. */
function changeElsewhere(shared: EditorText, change: (text: Y.Text) => void) {
  act(() => shared.text.doc?.transact(() => change(shared.text), ELSEWHERE));
}

/** Presses the editor's undo or redo keys. */
function runKey(view: EditorView, key: "Mod-z" | "Mod-Shift-z") {
  const shiftKey = key === "Mod-Shift-z";
  fireEvent.keyDown(view.contentDOM, {
    key: shiftKey ? "Z" : "z",
    keyCode: 90,
    ctrlKey: true,
    shiftKey,
  });
}

function setup({ value = "", ...overrides }: Partial<Props> & { value?: string } = {}) {
  const source = textSource(value);
  const props: Props = {
    text: source,
    mode: "live",
    readOnly: false,
    label: "Text",
    placeholder: "Type here",
    ...overrides,
  };
  const result = render(<MarkdownEditor {...props} />);
  const field = () => screen.getByRole("textbox", { name: "Text" });
  const view = () => {
    const found = EditorView.findFromDOM(field());
    if (!found) throw new Error("No editor");
    return found;
  };
  return {
    props,
    source,
    shared: () => source.get(),
    field,
    view,
    text: () => view().state.doc.toString(),
    rerender: (next: Partial<Props>) => result.rerender(<MarkdownEditor {...props} {...next} />),
    unmount: result.unmount,
    caretAt: (pos: number) => act(() => view().dispatch({ selection: { anchor: pos } })),
    caret: () => view().state.selection.main.head,
    /** Types `insert` at `from`, leaving the caret after it. */
    type: (from: number, insert: string) =>
      act(() =>
        view().dispatch({
          changes: { from, insert },
          selection: { anchor: from + insert.length },
          userEvent: "input.type",
        }),
      ),
    /** The text of each element that has `className`. */
    styled: (className: string) =>
      Array.from(field().querySelectorAll(`.${className}`), (el) => el.textContent),
  };
}

describe("MarkdownEditor", () => {
  it("shows its value as an editable, labelled text field", () => {
    const editor = setup({ value: "hello" });
    expect(editor.text()).toBe("hello");
    expect(editor.field().getAttribute("contenteditable")).toBe("true");
    expect(editor.field().getAttribute("aria-readonly")).toBeNull();
  });

  it("draws nothing for a table's hidden pipes, which would take a click beside a cell's text", () => {
    const editor = setup({ value: "| a   | b   |\n| --- | --- |" });
    const hidden = editor.field().querySelectorAll(".cm-md-table-row span:not([class])");
    const styles = Array.from(hidden, (el) => getComputedStyle(el).display);
    // The row's first pipe, and the one after each of its cells.
    expect(styles).toEqual(["none", "none", "none"]);
  });

  it("writes what is typed into the shared text", () => {
    const editor = setup({ value: "hello" });
    editor.type(5, "!");
    expect(editor.shared().text.toString()).toBe("hello!");
  });

  it("writes each character no clip can store, typed or pasted, as U+FFFD", () => {
    const editor = setup({ value: "ab" });
    editor.type(1, "\u0000x\ud800");
    expect(editor.text()).toBe("a\uFFFDx\uFFFDb");
    expect(editor.shared().text.toString()).toBe("a\uFFFDx\uFFFDb");
    expect(editor.caret()).toBe(4);
    fireEvent.paste(editor.field(), {
      clipboardData: { files: [], types: ["text/plain"], getData: () => "\u0000" },
    });
    expect(editor.shared().text.toString()).toBe("a\uFFFDx\uFFFD\uFFFDb");
  });

  it("shows a NUL written elsewhere as it came, which the shared text holds", () => {
    const editor = setup({ value: "ab" });
    changeElsewhere(editor.shared(), (text) => text.insert(1, "\u0000"));
    expect(editor.text()).toBe("a\u0000b");
    expect(editor.shared().text.toString()).toBe("a\u0000b");
  });

  it("shows a change made elsewhere without writing it back", () => {
    const editor = setup({ value: "hello" });
    const origins: unknown[] = [];
    editor.shared().text.doc?.on("update", (_u: Uint8Array, origin: unknown) => {
      origins.push(origin);
    });
    changeElsewhere(editor.shared(), (text) => text.insert(5, " world"));
    expect(editor.text()).toBe("hello world");
    expect(origins).toEqual([ELSEWHERE]);
  });

  it("keeps the caret on its words when text is added before them elsewhere", () => {
    const editor = setup({ value: "world" });
    editor.caretAt(3);
    changeElsewhere(editor.shared(), (text) => text.insert(0, "hello "));
    expect(editor.caret()).toBe(9);
  });

  it("undoes and redoes only its own edits, never a change made elsewhere", () => {
    const editor = setup({ value: "b" });
    editor.type(1, "!");
    changeElsewhere(editor.shared(), (text) => text.insert(0, "a "));
    expect(editor.text()).toBe("a b!");
    runKey(editor.view(), "Mod-z");
    expect(editor.text()).toBe("a b");
    runKey(editor.view(), "Mod-Shift-z");
    expect(editor.text()).toBe("a b!");
  });

  it("undoes and redoes nothing while read-only, by key or by the browser's own undo", () => {
    const editor = setup({ value: "hello" });
    editor.type(5, " world");
    editor.rerender({ readOnly: true });
    runKey(editor.view(), "Mod-z");
    fireEvent(
      editor.field(),
      new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true }),
    );
    expect(editor.text()).toBe("hello world");
    expect(editor.shared().text.toString()).toBe("hello world");
    editor.rerender({ readOnly: false });
    runKey(editor.view(), "Mod-z");
    expect(editor.text()).toBe("hello");
  });

  it("edits the text that replaced its own at once, and leaves the old one alone", () => {
    const editor = setup({ value: "old" });
    const before = editor.shared();
    const next = sharedText("new text");
    // No render in between: a key pressed right after the replacement goes into the new text.
    editor.source.replace(next);
    expect(editor.text()).toBe("new text");
    editor.type(8, "!");
    expect(next.text.toString()).toBe("new text!");
    expect(before.text.toString()).toBe("old");
    changeElsewhere(before, (text) => text.insert(0, "x"));
    expect(editor.text()).toBe("new text!");
  });

  it("can't be edited when read-only, and says so", () => {
    const editor = setup({ value: "hello", readOnly: true });
    expect(editor.field().getAttribute("aria-readonly")).toBe("true");
    fireEvent.paste(editor.field(), {
      clipboardData: { files: [], types: ["text/plain"], getData: () => "x" },
    });
    expect(editor.text()).toBe("hello");
  });

  it("keeps the Markdown keys from changing read-only text", () => {
    for (const [value, key] of [
      ["- item", "Enter"],
      ["- a\n- b", "Tab"],
    ] as const) {
      const editor = setup({ value, readOnly: true });
      editor.caretAt(value.length);
      fireEvent.keyDown(editor.field(), { key });
      expect(editor.text()).toBe(value);
      expect(editor.shared().text.toString()).toBe(value);
      editor.unmount();
    }
  });

  it("asks for no on-screen keyboard while read-only, and stays focusable to select text", () => {
    const editor = setup({ value: "hello", readOnly: true });
    expect(editor.field().getAttribute("inputmode")).toBe("none");
    editor.rerender({ readOnly: false });
    expect(editor.field().getAttribute("inputmode")).toBeNull();
  });

  it.each(["live", "source"] as const)(
    "keeps the line's indent exactly on Enter (in %s)",
    (mode) => {
      for (const [value, expected] of [
        ["```\n    code\n```", "```\n    code\n    \n```"],
        ["```\n\tcode\n```", "```\n\tcode\n\t\n```"],
      ] as const) {
        const editor = setup({ value, mode });
        editor.caretAt(value.length - 4);
        fireEvent.keyDown(editor.field(), { key: "Enter" });
        expect(editor.text()).toBe(expected);
        editor.unmount();
      }
    },
  );

  it("hands the content element to the page while mounted", () => {
    const onContentElement = vi.fn();
    const editor = setup({ onContentElement });
    expect(onContentElement).toHaveBeenLastCalledWith(editor.field());
    editor.unmount();
    expect(onContentElement).toHaveBeenLastCalledWith(null);
  });

  describe("hidden and shown again", () => {
    function inActivity(value: string) {
      const source = textSource(value);
      const props: Props = {
        text: source,
        mode: "live",
        readOnly: false,
        label: "Text",
        placeholder: "",
      };
      const show = (mode: "visible" | "hidden", next: Partial<Props> = {}) => (
        <Activity mode={mode}>
          <MarkdownEditor {...props} {...next} />
        </Activity>
      );
      const result = render(show("visible"));
      const view = () => {
        const found = EditorView.findFromDOM(
          screen.getByRole("textbox", { name: "Text", hidden: true }),
        );
        if (!found) throw new Error("No editor");
        return found;
      };
      return {
        source,
        view,
        show: (...args: Parameters<typeof show>) => result.rerender(show(...args)),
      };
    }

    it("keeps the caret and the undo history", () => {
      const editor = inActivity("hello");
      act(() =>
        editor.view().dispatch({
          changes: { from: 5, insert: "!" },
          selection: { anchor: 2 },
          userEvent: "input.type",
        }),
      );
      editor.show("hidden");
      editor.show("visible");
      expect(editor.view().state.selection.main.head).toBe(2);
      runKey(editor.view(), "Mod-z");
      expect(editor.view().state.doc.toString()).toBe("hello");
    });

    it("shows what changed elsewhere while it was hidden, and edits from there", () => {
      const editor = inActivity("world");
      act(() => editor.view().dispatch({ selection: { anchor: 3 } }));
      editor.show("hidden");
      changeElsewhere(editor.source.get(), (text) => text.insert(0, "hello "));
      editor.show("visible");
      expect(editor.view().state.doc.toString()).toBe("hello world");
      expect(editor.view().state.selection.main.head).toBe(9);
      act(() =>
        editor.view().dispatch({ changes: { from: 11, insert: "!" }, userEvent: "input.type" }),
      );
      expect(editor.source.get().text.toString()).toBe("hello world!");
    });

    it("edits the text that replaced its own while it was hidden", () => {
      const editor = inActivity("old");
      const before = editor.source.get();
      const next = sharedText("new");
      editor.show("hidden");
      editor.source.replace(next);
      editor.show("visible");
      expect(editor.view().state.doc.toString()).toBe("new");
      act(() =>
        editor.view().dispatch({ changes: { from: 3, insert: "!" }, userEvent: "input.type" }),
      );
      expect(next.text.toString()).toBe("new!");
      expect(before.text.toString()).toBe("old");
    });

    it("takes the settings that changed while it was hidden", () => {
      const editor = inActivity("`code`");
      editor.show("hidden");
      editor.show("visible", { mode: "source", readOnly: true });
      expect(editor.view().state.readOnly).toBe(true);
      expect(editor.view().contentDOM.querySelector(".cm-md-code")?.textContent).toBe("`code`");
    });
  });

  describe("links", () => {
    const linked = "see [site](https://a.test) now";

    it("opens a link by a press on it, in a tab that can't reach the page", () => {
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      const editor = setup({ value: linked });
      editor.caretAt(0);
      const link = editor.field().querySelector(".cm-md-link");
      if (!link) throw new Error("No link");
      fireEvent.mouseDown(link, { button: 0 });
      expect(open.mock.calls).toEqual([["https://a.test/", "_blank", "noopener,noreferrer"]]);
    });
  });

  describe("pasting", () => {
    const paste = (field: HTMLElement, text: string) =>
      fireEvent.paste(field, {
        clipboardData: { files: [], types: ["text/plain"], getData: () => text },
      });

    it("lets the page take a paste, with the selection it would replace", () => {
      const onPaste = vi.fn(() => true);
      const editor = setup({ value: "hello", onPaste });
      editor.caretAt(5);
      paste(editor.field(), "!");
      expect(onPaste).toHaveBeenCalledWith(expect.any(Event), [5, 5]);
      expect(editor.text()).toBe("hello");
    });

    it("pastes the text when the page leaves it", () => {
      const editor = setup({ value: "hello", onPaste: () => false });
      editor.caretAt(5);
      paste(editor.field(), "!");
      expect(editor.text()).toBe("hello!");
    });
  });

  it("leaves dropped files to the page instead of reading them into the text", async () => {
    const onDrop = vi.fn();
    const props: Props = {
      text: textSource("hello"),
      mode: "live",
      readOnly: false,
      label: "Text",
      placeholder: "",
    };
    render(
      <div onDrop={onDrop}>
        <MarkdownEditor {...props} />
      </div>,
    );
    const field = screen.getByRole("textbox", { name: "Text" });
    const file = new File(["dropped"], "a.txt", { type: "text/plain" });
    // CodeMirror would read the file into the text with a FileReader: it must never start.
    const read = vi.spyOn(FileReader.prototype, "readAsText");
    fireEvent.drop(field, { dataTransfer: { files: [file], types: ["Files"] } });
    expect(onDrop).toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(EditorView.findFromDOM(field)?.state.doc.toString()).toBe("hello");
  });

  describe("formatted", () => {
    it("says its own words in the reader's language, and again after a switch", () => {
      const props: Props = {
        text: textSource("```js\nlet a\n```\nafter"),
        mode: "live",
        readOnly: false,
        label: "Text",
        placeholder: "",
      };
      const shown = (locale: "en" | "vi") => (
        <LocaleProvider locale={locale}>
          <MarkdownEditor {...props} />
        </LocaleProvider>
      );
      const { rerender } = render(shown("vi"));
      const field = screen.getByRole("textbox", { name: "Text" });
      // Off the block, where its flair names the button.
      act(() => EditorView.findFromDOM(field)?.dispatch({ selection: { anchor: 18 } }));
      screen.getByRole("button", { name: MESSAGES.vi.clip.text.editor.Copy });
      rerender(shown("en"));
      screen.getByRole("button", { name: MESSAGES.en.clip.text.editor.Copy });
    });

    it("starts the next list item on Enter, the items after it numbered on in the shared text", () => {
      const editor = setup({ value: "1. a\n2. b" });
      editor.caretAt(4);
      fireEvent.keyDown(editor.field(), { key: "Enter" });
      expect(editor.text()).toBe("1. a\n2. \n3. b");
      expect(editor.shared().text.toString()).toBe("1. a\n2. \n3. b");
      expect(editor.caret()).toBe(8);
    });
  });

  describe("formats", () => {
    /** An editor of `value`, with `run`, which runs a toolbar's command in it. */
    function commanded(value: string, overrides: Partial<Props> = {}) {
      let commands: ((command: EditorCommand) => void) | null = null;
      const editor = setup({ value, ...overrides, onCommands: (run) => (commands = run) });
      return { ...editor, run: (command: EditorCommand) => act(() => commands?.(command)) };
    }

    it("applies a format to the shared text and focuses the editor", () => {
      const editor = commanded("say hi");
      editor.caretAt(5);
      editor.run({ format: "bold" });
      expect(editor.shared().text.toString()).toBe("say **hi**");
      expect(editor.view().hasFocus).toBe(true);
    });

    it("sets a heading's level, and takes the heading off", () => {
      const editor = commanded("say hi");
      editor.run({ heading: 2 });
      expect(editor.shared().text.toString()).toBe("## say hi");
      editor.run({ heading: 0 });
      expect(editor.shared().text.toString()).toBe("say hi");
      expect(editor.view().hasFocus).toBe(true);
    });

    it("nests a list item and moves it back out, as Tab and Shift-Tab do", () => {
      const editor = commanded("- a\n- b");
      editor.caretAt(7);
      editor.run({ edit: "indent" });
      expect(editor.text()).toBe("- a\n\t- b");
      editor.run({ edit: "outdent" });
      expect(editor.text()).toBe("- a\n- b");
      expect(editor.view().hasFocus).toBe(true);
    });

    it("undoes and redoes the editor's own edits", () => {
      const editor = commanded("say");
      editor.type(3, " hi");
      editor.run({ edit: "undo" });
      expect(editor.shared().text.toString()).toBe("say");
      editor.run({ edit: "redo" });
      expect(editor.shared().text.toString()).toBe("say hi");
      expect(editor.view().hasFocus).toBe(true);
    });

    it("undoes nothing in text turned read-only", () => {
      const editor = commanded("say");
      editor.type(3, " hi");
      editor.rerender({ readOnly: true });
      editor.run({ edit: "undo" });
      expect(editor.shared().text.toString()).toBe("say hi");
    });

    it("hands the commands back as null once unmounted", () => {
      const onCommands = vi.fn();
      const editor = setup({ onCommands });
      editor.unmount();
      expect(onCommands).toHaveBeenLastCalledWith(null);
    });

    it("applies a format by its shortcut, in Source mode too", () => {
      const editor = setup({ value: "say hi", mode: "source" });
      editor.caretAt(5);
      fireEvent.keyDown(editor.field(), { key: "b", keyCode: 66, ctrlKey: true });
      expect(editor.text()).toBe("say **hi**");
    });

    it("leaves read-only text alone", () => {
      const editor = setup({ value: "say hi", readOnly: true });
      editor.caretAt(5);
      fireEvent.keyDown(editor.field(), { key: "b", keyCode: 66, ctrlKey: true });
      expect(editor.text()).toBe("say hi");
    });

    it("reports the formats the caret is in only when they change", () => {
      const onFormats = vi.fn();
      const editor = setup({ value: "**bold** plain", onFormats });
      editor.caretAt(3);
      expect([...onFormats.mock.lastCall?.[0].pressed]).toEqual(["bold"]);
      editor.caretAt(4);
      expect(onFormats).toHaveBeenCalledTimes(1);
      editor.caretAt(11);
      expect([...onFormats.mock.lastCall?.[0].pressed]).toEqual([]);
      expect(onFormats).toHaveBeenCalledTimes(2);
    });

    it("reports the heading's level when it changes", () => {
      const onFormats = vi.fn();
      const editor = setup({ value: "# one\n## two\n## three", onFormats });
      editor.caretAt(8);
      expect(onFormats.mock.lastCall?.[0].heading).toBe(2);
      editor.caretAt(16);
      expect(onFormats).toHaveBeenCalledTimes(1);
      editor.caretAt(2);
      expect(onFormats.mock.lastCall?.[0].heading).toBe(1);
      expect(onFormats).toHaveBeenCalledTimes(2);
    });

    it("keeps the caret between what covers the window's top and bottom, as it does now", () => {
      let covers = { top: 40, bottom: 50 };
      const editor = setup({ value: "text", covers: () => covers });
      const view = editor.view();
      const margins = () => view.state.facet(EditorView.scrollMargins).map((m) => m(view));
      expect(margins()).toContainEqual({ top: 40, bottom: 50 });
      covers = { top: 0, bottom: 0 };
      expect(margins()).toContainEqual({ top: 0, bottom: 0 });
    });

    it("leaves the caret's margin alone where nothing covers the window", () => {
      const editor = setup({ value: "text" });
      const view = editor.view();
      const bottoms = view.state.facet(EditorView.scrollMargins).map((m) => m(view)?.bottom);
      expect(bottoms).toContain(0);
    });
  });

  describe("in Source mode", () => {
    it("shows every character as typed, styled, with no box for a task", () => {
      const editor = setup({ value: "# T\n- [ ] a **bold**", mode: "source" });
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(editor.styled("cm-md-heading")).toEqual(["# T"]);
      expect(editor.styled("cm-md-strong")).toEqual(["**bold**"]);
      expect(editor.field().textContent).toBe("# T- [ ] a **bold**");
    });

    it("switches with the mode, keeping the text", () => {
      const editor = setup({ value: "x `code`", mode: "source" });
      editor.rerender({ mode: "live" });
      expect(editor.styled("cm-md-code")).toEqual(["code"]);
      editor.rerender({ mode: "source" });
      expect(editor.styled("cm-md-code")).toEqual(["`code`"]);
      expect(editor.text()).toBe("x `code`");
    });

    it("works a list's keys as formatted text does", () => {
      const editor = setup({ value: "- a", mode: "source" });
      editor.caretAt(3);
      fireEvent.keyDown(editor.field(), { key: "Enter" });
      expect(editor.text()).toBe("- a\n- ");
    });
  });

  describe("in Reading view", () => {
    it("shows no syntax where the selection is", () => {
      const editor = setup({ value: "say **bold**", mode: "reading", readOnly: true });
      editor.caretAt(7);
      expect(editor.styled("cm-md-strong")).toEqual(["bold"]);
    });
  });
});
