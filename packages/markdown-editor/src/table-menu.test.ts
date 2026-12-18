// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formattedMarkdown } from "./live-preview.ts";
import { markdownSyntax } from "./markdown-syntax.ts";
import { tableMenu, type MenuPoint } from "./table-menu.ts";

const DOC = "text\n\n| a   | bb  |\n| --- | --- |";
const A = DOC.indexOf("a ");
const B = DOC.indexOf("bb");

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

/**
 * An editor of `DOC` with the caret at `caret`, where a point on the screen is the position
 * `pointed`, and what its table's menu was asked for with.
 */
function editorOf(caret: number, pointed: number | null, readOnly = false) {
  const asked: MenuPoint[] = [];
  /** Whether each move of the caret was made as a click makes one. */
  const clicks: boolean[] = [];
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: DOC,
      selection: { anchor: caret },
      extensions: [
        markdownSyntax,
        formattedMarkdown,
        tableMenu((at) => asked.push(at)),
        EditorView.updateListener.of(({ transactions }) =>
          clicks.push(...transactions.map((tr) => tr.isUserEvent("select.pointer"))),
        ),
        EditorState.readOnly.of(readOnly),
      ],
    }),
  });
  views.push(view);
  vi.spyOn(view, "posAtCoords").mockReturnValue(pointed);
  vi.spyOn(view, "coordsAtPos").mockReturnValue({ left: 7, right: 8, top: 20, bottom: 36 });
  /** Asks for a menu at (30, 40) with `button`; whether the browser's own was kept back. */
  const ask = (button: number) => {
    const event = new MouseEvent("contextmenu", {
      button,
      clientX: 30,
      clientY: 40,
      bubbles: true,
      cancelable: true,
    });
    view.contentDOM.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { view, asked, clicks, ask };
}

describe("tableMenu", () => {
  it("asks for the menu where a cell is right-clicked, the caret put in that cell's text", () => {
    const { view, asked, clicks, ask } = editorOf(0, B + 3);
    expect(ask(2)).toBe(true);
    expect(asked).toEqual([{ x: 30, y: 40 }]);
    expect(view.state.selection.main.head).toBe(B + 2);
    expect(clicks).toEqual([true]);
  });

  it("keeps a selection in the cell asked in, and a caret there", () => {
    const { view, asked, ask } = editorOf(B, B + 1);
    view.dispatch({ selection: { anchor: B, head: B + 2 } });
    expect(ask(2)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(view.state.selection.main).toMatchObject({ from: B, to: B + 2 });
  });

  it("keeps a selection of all of the cell asked in", () => {
    const { view, asked, ask } = editorOf(0, B);
    // From the pipe before the cell's text to the one after.
    view.dispatch({ selection: { anchor: B - 1, head: B + 4 } });
    expect(ask(2)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(view.state.selection.main).toMatchObject({ from: B - 1, to: B + 4 });
  });

  it("asks at the caret for the keyboard's menu key, which points at no cell", () => {
    const { asked, ask } = editorOf(A, null);
    expect(ask(0)).toBe(true);
    expect(asked).toEqual([{ x: 7, y: 36 }]);
  });

  it.each([
    ["a right click outside a table, the caret in a cell", A, 1, 2],
    ["a right click on nothing, the caret in a cell", A, null, 2],
    ["the menu key with the caret outside a table", 1, null, 0],
    ["a long press outside a table, the caret there too", 1, 2, 0],
  ])("leaves the browser's menu to %s", (_, caret, pointed, button) => {
    const { view, asked, ask } = editorOf(caret, pointed);
    expect(ask(button)).toBe(false);
    expect(asked).toEqual([]);
    expect(view.state.selection.main.head).toBe(caret);
  });

  it("leaves the browser's menu to read-only text", () => {
    const { asked, ask } = editorOf(A, A, true);
    expect(ask(2)).toBe(false);
    expect(asked).toEqual([]);
  });
});
