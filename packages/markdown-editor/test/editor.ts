import { ensureSyntaxTree } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownSyntax } from "../src/markdown-syntax.ts";
import { markdownMode, type ViewMode } from "../src/modes.ts";

const open: EditorView[] = [];

/** Destroys every editor `editorOf` made; the test setup runs it after each test. */
export function destroyEditors() {
  open.splice(0).forEach((view) => view.destroy());
}

/**
 * An editor drawing `value` as Markdown in `mode` (formatted, as Live Preview, unless named),
 * with its keys, the caret at the start, and what tests ask of it.
 */
export function editorOf(
  value: string,
  { readOnly = false, mode = "live" }: { readOnly?: boolean; mode?: ViewMode } = {},
) {
  const shown = new Compartment();
  /** How many presses the mode's handlers left to the editor. */
  let left = 0;
  const state = EditorState.create({
    doc: value,
    extensions: [
      markdownSyntax,
      shown.of(markdownMode(mode)),
      // After the mode's own handlers: it sees only the presses they leave to the editor.
      EditorView.domEventHandlers({
        mousedown: () => {
          left += 1;
          return false;
        },
      }),
      EditorState.readOnly.of(readOnly),
    ],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const view = new EditorView({ state, parent: document.body });
  open.push(view);
  const boxes = () =>
    Array.from(view.contentDOM.querySelectorAll<HTMLInputElement>("input.cm-md-task"));
  return {
    view,
    field: () => view.contentDOM,
    text: () => view.state.doc.toString(),
    caret: () => view.state.selection.main.head,
    /** Shows the text in another mode, as a host's switch does. */
    show: (next: ViewMode) => view.dispatch({ effects: shown.reconfigure(markdownMode(next)) }),
    caretAt: (pos: number) => view.dispatch({ selection: { anchor: pos } }),
    /** Types `insert` at `from`, leaving the caret after it. */
    type: (from: number, insert: string) =>
      view.dispatch({
        changes: { from, insert },
        selection: { anchor: from + insert.length },
        userEvent: "input.type",
      }),
    /** Presses `key` in the text; false if a key binding took it. */
    press: (key: string) =>
      view.contentDOM.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      ),
    /**
     * Presses `target` with the mouse's `button`, the main one unless named, with the keys
     * `held`: whether a handler of the mode took the press, leaving the editor none of it (no
     * caret placed, no selection started).
     */
    mouseDown: (target: Element, button = 0, held: MouseEventInit = {}) => {
      const before = left;
      const press = new MouseEvent("mousedown", {
        ...held,
        button,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(press);
      return { taken: left === before && press.defaultPrevented };
    },
    /** The text of each element that has `className`. */
    styled: (className: string) =>
      Array.from(view.contentDOM.querySelectorAll(`.${className}`), (el) => el.textContent),
    /** The tasks' boxes. */
    boxes,
    /** The one task's box. */
    box: () => {
      const [box, ...more] = boxes();
      if (!box || more.length > 0) throw new Error("Not one task box");
      return box;
    },
  };
}
