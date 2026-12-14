// @vitest-environment jsdom
import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { MarkdownEditor, type EditorText, type TextSource } from "./markdown-editor";
import { FORMATS } from "./markdown-format";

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
    formatted: true,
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
      ["```", "Enter"],
      ["- ", "Backspace"],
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

  it.each([true, false])(
    "keeps the line's indent exactly on Enter (formatted: %s)",
    (formatted) => {
      for (const [value, expected] of [
        ["```\n    code\n```", "```\n    code\n    \n```"],
        ["```\n\tcode\n```", "```\n\tcode\n\t\n```"],
      ] as const) {
        const editor = setup({ value, formatted });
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
        formatted: true,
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
      editor.show("visible", { formatted: false, readOnly: true });
      expect(editor.view().state.readOnly).toBe(true);
      expect(editor.view().contentDOM.querySelector(".cm-md-code")).toBeNull();
    });
  });

  describe("links", () => {
    const linked = "see [site](https://a.test) now";

    it("opens a link on Ctrl-click, in a tab that can't reach the page", () => {
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      const editor = setup({ value: linked });
      const link = editor.field().querySelector(".cm-md-link");
      if (!link) throw new Error("No link");
      fireEvent.mouseDown(link, { button: 0 });
      expect(open).not.toHaveBeenCalled();
      fireEvent.mouseDown(link, { button: 0, ctrlKey: true });
      expect(open).toHaveBeenCalledWith("https://a.test/", "_blank", "noopener,noreferrer");
      open.mockRestore();
    });

    it("opens a link on Cmd-click on Apple devices, where Ctrl-click opens a menu", () => {
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh");
      const editor = setup({ value: linked });
      const link = editor.field().querySelector(".cm-md-link");
      if (!link) throw new Error("No link");
      fireEvent.mouseDown(link, { button: 0, ctrlKey: true });
      expect(open).not.toHaveBeenCalled();
      fireEvent.mouseDown(link, { button: 0, metaKey: true });
      expect(open).toHaveBeenCalledWith("https://a.test/", "_blank", "noopener,noreferrer");
      agent.mockRestore();
      open.mockRestore();
    });

    it("reports the link the caret is in, once the caret has been placed", () => {
      const onCaretLink = vi.fn();
      const editor = setup({ value: "[site](https://a.test) now", onCaretLink });
      expect(onCaretLink).not.toHaveBeenCalled();
      act(() => editor.field().focus());
      expect(onCaretLink).toHaveBeenLastCalledWith("https://a.test/");
      editor.caretAt(editor.text().length);
      expect(onCaretLink).toHaveBeenLastCalledWith(null);
      editor.caretAt(2);
      expect(onCaretLink).toHaveBeenLastCalledWith("https://a.test/");
      editor.rerender({ formatted: false });
      expect(onCaretLink).toHaveBeenLastCalledWith(null);
      expect(onCaretLink).toHaveBeenCalledTimes(4);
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
      formatted: true,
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
    it("styles each kind of span", () => {
      const editor = setup({ value: "**bold** *em* ~~gone~~ `code` [site](https://a.test) x" });
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-strong")).toEqual(["bold"]);
      expect(editor.styled("cm-md-em")).toEqual(["em"]);
      expect(editor.styled("cm-md-strike")).toEqual(["gone"]);
      expect(editor.styled("cm-md-code")).toEqual(["code"]);
      expect(editor.styled("cm-md-link")).toEqual(["site"]);
    });

    it("shows a span's markup while the caret is inside it", () => {
      const editor = setup({ value: "a `code` b" });
      editor.caretAt(0);
      expect(editor.styled("cm-md-code")).toEqual(["code"]);
      editor.caretAt(4);
      expect(editor.styled("cm-md-code")).toEqual(["`code`"]);
    });

    it("hides the markup as soon as a span is closed", () => {
      const editor = setup({ value: "a `code" });
      editor.type(7, "`");
      expect(editor.styled("cm-md-code")).toEqual(["code"]);
    });

    it("styles bare links", () => {
      const editor = setup({ value: "see https://a.test/x now" });
      expect(editor.styled("cm-md-link")).toEqual(["https://a.test/x"]);
    });

    it("leaves images and reference links as typed", () => {
      const editor = setup({ value: "![alt](https://a.test/i.png) [a][b]\n\n[b]: https://a.test" });
      editor.caretAt(editor.text().length);
      expect(editor.field().textContent).toContain("![alt](https://a.test/i.png) [a][b]");
    });

    it("draws a code block as a box with its fences hidden, in the code or out of it", () => {
      const editor = setup({ value: "```js\nlet a\n```\nafter" });
      for (const at of [editor.text().length, 6, 8, 11]) {
        editor.caretAt(at);
        expect(editor.styled("cm-md-block")).toEqual(["let a"]);
      }
    });

    it("keeps the fences hidden under a selection that passes over them", () => {
      const editor = setup({ value: "a\n```js\nlet a\n```\nafter" });
      act(() => {
        const view = EditorView.findFromDOM(editor.field());
        view?.dispatch({ selection: { anchor: 0, head: editor.text().length } });
      });
      expect(editor.styled("cm-md-block")).toEqual(["let a"]);
    });

    it("shows a fence while the caret is on its line, as when typing it", () => {
      const editor = setup({ value: "```js\nlet a\n```\nafter" });
      editor.caretAt(14);
      expect(editor.styled("cm-md-block")).toEqual(["", "let a", "```"]);
    });

    // End needs layout to find a line's visual end, which jsdom lacks: the smoke test covers it.
    it("stops Home at a code block's first character", () => {
      const editor = setup({ value: "a\n```\nlet a\n```\nb" });
      editor.caretAt(8);
      fireEvent.keyDown(editor.field(), { key: "Home" });
      expect(editor.caret()).toBe(6);
      fireEvent.keyDown(editor.field(), { key: "Home" });
      expect(editor.caret()).toBe(6);
    });

    it("adds a line to go to when the arrow keys leave a block at an end of the text", () => {
      const editor = setup({ value: "```\nx\n```" });
      editor.caretAt(5);
      fireEvent.keyDown(editor.field(), { key: "ArrowDown" });
      expect(editor.text()).toBe("```\nx\n```\n");
      expect(editor.caret()).toBe(10);
      editor.caretAt(4);
      fireEvent.keyDown(editor.field(), { key: "ArrowUp" });
      expect(editor.text()).toBe("\n```\nx\n```\n");
      expect(editor.caret()).toBe(0);
    });

    it("adds a line when the space below a block that ends the text is clicked", () => {
      const editor = setup({ value: "```\nx\n```" });
      editor.caretAt(5);
      fireEvent.mouseDown(editor.field(), { button: 0, clientY: 50 });
      expect(editor.text()).toBe("```\nx\n```\n");
      expect(editor.caret()).toBe(10);
    });

    describe("where a block leaves no line for the caret", () => {
      const twoBlocks = "```\nx\n```\n```\ny\n```";
      /** An editor on `value` with the caret in the code at `caret`, where fences are tucked. */
      function inCode(value: string, caret: number, props: Partial<Props> = {}) {
        const editor = setup({ value, ...props });
        editor.caretAt(caret);
        return editor;
      }
      const gaps = (editor: ReturnType<typeof setup>) =>
        Array.from(editor.field().querySelectorAll(".cm-md-gap"));
      const tap = (editor: ReturnType<typeof setup>, gap: number) =>
        fireEvent.mouseDown(gaps(editor)[gap] ?? editor.field(), { button: 0 });

      it("leaves room for a line above a block that starts the text and between two blocks", () => {
        expect(gaps(inCode(twoBlocks, 4))).toHaveLength(2);
      });

      it("leaves no room where a line is there already", () => {
        expect(gaps(inCode("a\n```\nx\n```\nb\n```\ny\n```", 6))).toHaveLength(0);
      });

      it("adds the line when its room is tapped, with the caret on it", () => {
        const editor = inCode(twoBlocks, 4);
        tap(editor, 1);
        expect(editor.text()).toBe("```\nx\n```\n\n```\ny\n```");
        expect(editor.caret()).toBe(10);
        editor.caretAt(4);
        tap(editor, 0);
        expect(editor.text()).toBe("\n```\nx\n```\n\n```\ny\n```");
        expect(editor.caret()).toBe(0);
        expect(gaps(editor)).toHaveLength(0);
      });

      it("adds the line when the down arrow leaves a block for the next", () => {
        const editor = inCode(twoBlocks, 5);
        fireEvent.keyDown(editor.field(), { key: "ArrowDown" });
        expect(editor.text()).toBe("```\nx\n```\n\n```\ny\n```");
        expect(editor.caret()).toBe(10);
      });

      it("adds the line when the up arrow leaves a block for the one before", () => {
        const editor = inCode(twoBlocks, 14);
        fireEvent.keyDown(editor.field(), { key: "ArrowUp" });
        expect(editor.text()).toBe("```\nx\n```\n\n```\ny\n```");
        expect(editor.caret()).toBe(10);
      });

      it("adds no line when read-only", () => {
        const editor = inCode(twoBlocks, 4, { readOnly: true });
        tap(editor, 1);
        expect(editor.text()).toBe(twoBlocks);
      });
    });

    it("lets the first line of a block's code be deleted", () => {
      const editor = setup({ value: "a\n```\nx\ny\n```\nb" });
      editor.caretAt(7);
      // With Shift held, browsers report the capital letter.
      fireEvent.keyDown(editor.field(), { key: "K", keyCode: 75, ctrlKey: true, shiftKey: true });
      expect(editor.text()).toBe("a\n```\ny\n```\nb");
    });

    it("takes a change made elsewhere to a block's fences, which typing couldn't make", () => {
      const editor = setup({ value: "a\n```\nx\n```\nb" });
      editor.caretAt(0);
      changeElsewhere(editor.shared(), (text) => text.delete(2, 4));
      expect(editor.text()).toBe("a\nx\n```\nb");
    });

    it("adds no line below a block when read-only", () => {
      const editor = setup({ value: "```\nx\n```", readOnly: true });
      editor.caretAt(5);
      fireEvent.mouseDown(editor.field(), { button: 0, clientY: 50 });
      expect(editor.text()).toBe("```\nx\n```");
    });

    it("draws a fence with none to close it as typed, and the text after it as text", () => {
      const editor = setup({ value: "intro\n``\nlater words" });
      editor.type(8, "`");
      expect(editor.field().textContent).toBe("intro```later words");
      expect(editor.styled("cm-md-block")).toEqual([]);
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-block")).toEqual([]);
    });

    it("keeps the formatting of the text after a fence none closes", () => {
      const editor = setup({ value: "intro\n``\n**later**" });
      editor.type(8, "`");
      expect(editor.field().textContent).toBe("intro```later");
      expect(editor.styled("cm-md-strong")).toEqual(["later"]);
    });

    it("makes a block of a fence once Enter closes it, leaving the text after it out", () => {
      const editor = setup({ value: "intro\n```\nlater words" });
      editor.caretAt(9);
      fireEvent.keyDown(editor.field(), { key: "Enter" });
      expect(editor.text()).toBe("intro\n```\n\n```\nlater words");
      expect(editor.styled("cm-md-block")).toEqual([""]);
    });

    it("draws a quote and hides its marker off the caret's line", () => {
      const editor = setup({ value: "> quoted\nafter" });
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-quote")).toEqual(["quoted"]);
      editor.caretAt(3);
      expect(editor.styled("cm-md-quote")).toEqual(["> quoted"]);
    });

    it("draws a heading by its level and hides its marker off the caret's line", () => {
      const editor = setup({ value: "# Title\n## Sub\n#### Small\nafter" });
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-h1")).toEqual(["Title"]);
      expect(editor.styled("cm-md-h2")).toEqual(["Sub"]);
      expect(editor.styled("cm-md-heading")).toEqual(["Title", "Sub", "Small"]);
      editor.caretAt(3);
      expect(editor.styled("cm-md-h1")).toEqual(["# Title"]);
    });

    it("leaves an underlined heading's marker as typed", () => {
      const editor = setup({ value: "Title\n===\nafter" });
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-heading")).toEqual([]);
      expect(editor.field().textContent).toContain("===");
    });

    it("keeps a heading's closing marker", () => {
      const editor = setup({ value: "# Title #\nafter" });
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-h1")).toEqual(["Title #"]);
    });

    it("draws a task's marker as a box named by its text, done ones struck", () => {
      const editor = setup({ value: "- [x] Bump\n- [ ] Rotate key" });
      const boxes = screen.getAllByRole("checkbox");
      expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, false]);
      expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(["Bump", "Rotate key"]);
      expect(editor.styled("cm-md-done")).toEqual(["Bump"]);
    });

    it("keeps the marker of an item with no text yet", () => {
      const editor = setup({ value: "-\nafter" });
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-list-mark")).toEqual(["-"]);
    });

    it("hides a task's list marker off the caret's line", () => {
      const editor = setup({ value: "- [ ] a\n- b\nafter" });
      editor.caretAt(editor.text().length);
      expect(editor.styled("cm-md-list-mark")).toEqual(["-"]);
      // The box shows no text: the task's line reads from the space before its own.
      expect(editor.field().textContent).toBe(" a- bafter");
      editor.caretAt(1);
      expect(editor.styled("cm-md-list-mark")).toEqual(["-", "-"]);
    });

    it("ticks and unticks a task by its box, in the shared text", () => {
      const editor = setup({ value: "- [ ] Rotate" });
      const box = () => screen.getByRole<HTMLInputElement>("checkbox");
      // Pressed, not tabbed to: focus stays in the text.
      expect(box().tabIndex).toBe(-1);
      fireEvent.mouseDown(box());
      expect(editor.shared().text.toString()).toBe("- [x] Rotate");
      expect(box().checked).toBe(true);
      fireEvent.mouseDown(box());
      expect(editor.shared().text.toString()).toBe("- [ ] Rotate");
      expect(box().checked).toBe(false);
    });

    it("names a task's box anew as its text changes", () => {
      const editor = setup({ value: "- [ ] Rotate" });
      editor.type(editor.text().length, " keys");
      expect(screen.getByRole("checkbox").getAttribute("aria-label")).toBe("Rotate keys");
    });

    it("ticks a task by the main button alone", () => {
      const editor = setup({ value: "- [ ] Rotate" });
      fireEvent.mouseDown(screen.getByRole("checkbox"), { button: 2 });
      expect(editor.text()).toBe("- [ ] Rotate");
    });

    it("leaves a task alone when the text is read-only, its box too", () => {
      const editor = setup({ value: "- [ ] Rotate", readOnly: true });
      const box = screen.getByRole<HTMLInputElement>("checkbox");
      fireEvent.mouseDown(box);
      fireEvent.click(box);
      expect(editor.text()).toBe("- [ ] Rotate");
      expect(box.checked).toBe(false);
    });

    it("closes a code block on Enter after its opening fence", () => {
      const editor = setup({ value: "```" });
      editor.caretAt(3);
      fireEvent.keyDown(editor.field(), { key: "Enter" });
      expect(editor.text()).toBe("```\n\n```\n");
      expect(editor.caret()).toBe(4);
    });
  });

  describe("formats", () => {
    it("applies a format to the shared text and focuses the editor", () => {
      let apply: ((format: "bold") => void) | null = null;
      const editor = setup({ value: "say hi", onFormatter: (f) => (apply = f) });
      editor.caretAt(5);
      act(() => apply?.("bold"));
      expect(editor.shared().text.toString()).toBe("say **hi**");
      expect(editor.view().hasFocus).toBe(true);
    });

    it("hands the formatter back as null once unmounted", () => {
      const onFormatter = vi.fn();
      const editor = setup({ onFormatter });
      editor.unmount();
      expect(onFormatter).toHaveBeenLastCalledWith(null);
    });

    it("applies a format by its shortcut, in raw text too", () => {
      const editor = setup({ value: "say hi", formatted: false });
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

    it("keeps the caret above what covers the window's bottom, as it covers it now", () => {
      let cover = 50;
      const editor = setup({ value: "text", bottomCover: () => cover });
      const view = editor.view();
      const bottoms = () => view.state.facet(EditorView.scrollMargins).map((m) => m(view)?.bottom);
      expect(bottoms()).toContain(50);
      cover = 0;
      expect(bottoms()).toContain(0);
    });

    it("leaves the caret's margin alone where nothing covers the window", () => {
      const editor = setup({ value: "text" });
      const view = editor.view();
      const bottoms = view.state.facet(EditorView.scrollMargins).map((m) => m(view)?.bottom);
      expect(bottoms).toContain(0);
    });

    it("reports the formats the caret can't take when only they change", () => {
      const onFormats = vi.fn();
      const editor = setup({ value: "a\n\n    code", onFormats });
      editor.caretAt(8);
      expect(onFormats).toHaveBeenCalledTimes(1);
      expect([...onFormats.mock.lastCall?.[0].pressed]).toEqual([]);
      // In an indented code block, which no button removes, every format is unavailable.
      expect(onFormats.mock.lastCall?.[0].unavailable.size).toBe(FORMATS.length);
    });
  });

  describe("raw", () => {
    it("shows a task's marker and a heading's as typed", () => {
      const editor = setup({ value: "# T\n- [ ] a", formatted: false });
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(editor.styled("cm-md-heading")).toEqual([]);
    });

    it("shows every character as typed", () => {
      const editor = setup({ value: "**bold** `code`", formatted: false });
      expect(editor.styled("cm-md-strong")).toEqual([]);
      expect(editor.field().textContent).toBe("**bold** `code`");
    });

    it("switches with formatted, keeping the text", () => {
      const editor = setup({ value: "`code`", formatted: false });
      editor.rerender({ formatted: true });
      expect(editor.styled("cm-md-code")).toEqual(["code"]);
      editor.rerender({ formatted: false });
      expect(editor.styled("cm-md-code")).toEqual([]);
      expect(editor.text()).toBe("`code`");
    });

    it("leaves Enter after a fence as a plain new line", () => {
      const editor = setup({ value: "```", formatted: false });
      editor.caretAt(3);
      fireEvent.keyDown(editor.field(), { key: "Enter" });
      expect(editor.text()).toBe("```\n");
    });
  });
});
