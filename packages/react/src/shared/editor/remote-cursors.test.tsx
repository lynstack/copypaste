// @vitest-environment jsdom
import { EditorView } from "@codemirror/view";
import { docOneLine } from "@copypaste/vitest-config";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { PEER_LABEL_SHOWN_MS } from "./editor-theme";
import { MarkdownEditor, type EditorText } from "./markdown-editor";
import type { RemoteCursor } from "./remote-cursors";

function setup(value: string) {
  const text = new Y.Doc().getText("text");
  text.insert(0, value);
  const shared: EditorText = {
    text,
    undoManager: new Y.UndoManager(text, { trackedOrigins: new Set() }),
  };
  const source = { get: () => shared, subscribe: () => () => {} };
  const onSelection = vi.fn();
  const props = {
    text: source,
    mode: "source" as const,
    readOnly: false,
    label: "Text",
    placeholder: "",
    onSelection,
  };
  const result = render(<MarkdownEditor {...props} />);
  const field = () => screen.getByRole("textbox", { name: "Text" });
  const view = () => EditorView.findFromDOM(field()) as EditorView;
  const cursorAt = (anchor: number, head = anchor): RemoteCursor => ({
    key: "peer",
    label: "Phone",
    color: 2,
    anchor: Y.createRelativePositionFromTypeIndex(text, anchor),
    head: Y.createRelativePositionFromTypeIndex(text, head),
    movedAt: 1,
  });
  return {
    text,
    onSelection,
    view,
    field,
    show: (cursors: RemoteCursor[]) =>
      result.rerender(<MarkdownEditor {...props} remoteCursors={cursors} />),
    cursorAt,
    carets: () =>
      Array.from(field().querySelectorAll<HTMLElement>(".cm-peer-caret"), (caret) => ({
        label: caret.dataset.label,
        at: view().posAtDOM(caret),
        hidden: caret.getAttribute("aria-hidden"),
      })),
    selected: () =>
      Array.from(field().querySelectorAll(".cm-peer-selection"), (el) => el.textContent).join(""),
  };
}

describe("remote cursors", () => {
  it("shows another device's caret and selection, named, hidden from screen readers", () => {
    const editor = setup("hello world");
    editor.show([editor.cursorAt(6, 11)]);
    expect(editor.carets()).toEqual([{ label: "Phone", at: 11, hidden: "true" }]);
    expect(editor.selected()).toBe("world");
    // The name is drawn, never text of the field's own.
    expect(editor.field().textContent).toBe("hello world");
  });

  it("keeps a caret beside its words through this editor's own typing", () => {
    const editor = setup("hello world");
    editor.show([editor.cursorAt(6)]);
    act(() => editor.view().dispatch({ changes: { from: 0, insert: ">> " } }));
    expect(editor.carets()).toMatchObject([{ at: 9 }]);
  });

  it("keeps a caret beside its words through a change made elsewhere", () => {
    const editor = setup("hello world");
    editor.show([editor.cursorAt(6)]);
    act(() => editor.text.doc?.transact(() => editor.text.insert(0, ">> "), "elsewhere"));
    expect(editor.view().state.doc.toString()).toBe(">> hello world");
    expect(editor.carets()).toMatchObject([{ at: 9 }]);
  });

  it("shows no caret whose words aren't in its text", () => {
    const editor = setup("hello");
    const other = new Y.Doc().getText("text");
    other.insert(0, "elsewhere");
    const position = Y.createRelativePositionFromTypeIndex(other, 3);
    editor.show([{ ...editor.cursorAt(1), anchor: position, head: position }]);
    expect(editor.carets()).toEqual([]);
  });

  it("shows no caret at a position Yjs can't resolve, and keeps working", () => {
    const editor = setup("hello");
    const unknownKind = Y.decodeRelativePosition(new Uint8Array([3, 3]));
    editor.show([{ ...editor.cursorAt(1), head: unknownKind }, editor.cursorAt(2)]);
    expect(editor.carets()).toMatchObject([{ at: 2 }]);
  });

  it("states how long a caret's name shows as the live sync doc does", () => {
    expect(docOneLine("docs/architecture/live-sync.md")).toContain(
      `its name above for ${PEER_LABEL_SHOWN_MS / 1000} s`,
    );
  });

  it("reports its own selection while focused, and null once focus leaves", async () => {
    const editor = setup("hello");
    act(() => editor.view().dispatch({ selection: { anchor: 2 } }));
    expect(editor.onSelection).not.toHaveBeenCalled();
    act(() => editor.field().focus());
    act(() => editor.view().dispatch({ selection: { anchor: 1, head: 3 } }));
    expect(editor.onSelection).toHaveBeenLastCalledWith({ anchor: 1, head: 3 });
    act(() => editor.field().blur());
    // CodeMirror notes a change of focus on its next tick.
    await vi.waitFor(() => expect(editor.onSelection).toHaveBeenLastCalledWith(null));
  });
});
