import { Decoration, EditorView, WidgetType } from "@codemirror/view";

/** A task's `[ ]` or `[x]`, drawn as a box that ticks it by changing the text. */
class TaskBox extends WidgetType {
  readonly checked: boolean;
  /** The task's own text, which names the box for screen readers. */
  readonly label: string;

  constructor(checked: boolean, label: string) {
    super();
    this.checked = checked;
    this.label = label;
  }

  override eq(other: TaskBox) {
    return other.checked === this.checked && other.label === this.label;
  }

  toDOM() {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-md-task";
    box.checked = this.checked;
    box.setAttribute("aria-label", this.label);
    // Focus stays in the text: the box is reached by its click, its state by the text.
    box.tabIndex = -1;
    return box;
  }

  override ignoreEvent() {
    return false;
  }
}

const doneStyle = Decoration.mark({ class: "cm-md-done" });

/** The `#`s of a task's heading, no part of its name. */
const HEADING_MARKS = /^#{1,6}(?:[ \t]+|$)/;

/** The decorations of a task whose marker spans `[from, to)`, its text running to `end`. */
export function taskDecorations(view: EditorView, from: number, to: number, end: number) {
  const marker = view.state.sliceDoc(from, to);
  const checked = /x/i.test(marker);
  const text = view.state.sliceDoc(to, end);
  const label = text.trim().replace(HEADING_MARKS, "");
  const box = Decoration.replace({ widget: new TaskBox(checked, label) }).range(from, to);
  const start = to + text.length - text.trimStart().length;
  return checked && end > start ? [box, doneStyle.range(start, end)] : [box];
}

/** A task's marker as the parser reads one: `[ ]`, `[x]` or `[X]`. */
const TASK_MARKER = /^\[[ xX]\]$/;

/** Ticks or unticks the task whose box is at `pos`, unless the text is read-only. */
function toggleTask(view: EditorView, pos: number) {
  const marker = view.state.sliceDoc(pos, pos + 3);
  if (view.state.readOnly || !TASK_MARKER.test(marker)) return;
  view.dispatch({
    changes: { from: pos + 1, to: pos + 2, insert: marker[1] === " " ? "x" : " " },
    userEvent: "input",
  });
}

const boxOf = (event: Event) =>
  event.target instanceof Element ? event.target.closest(".cm-md-task") : null;

/**
 * A press on a task's box ticks it, without moving the caret there. The box's own click is
 * canceled: only the text says whether it is ticked, and read-only text stays as it is.
 */
export const taskClicks = EditorView.domEventHandlers({
  mousedown: (event, view) => {
    const box = boxOf(event);
    if (!box || event.button !== 0) return false;
    event.preventDefault();
    toggleTask(view, view.posAtDOM(box));
    return true;
  },
  click: (event) => {
    if (!boxOf(event)) return false;
    event.preventDefault();
    return true;
  },
});
