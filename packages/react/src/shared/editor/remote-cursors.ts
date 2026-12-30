import { StateEffect, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { ySyncAnnotation, ySyncFacet } from "y-codemirror.next";
import * as Y from "yjs";
import type { AvatarIdentity } from "#/shared/ui";

/** Another device's caret and selection in the text, where its edits would go. */
export type RemoteCursor = {
  key: string;
  /** The device's name, shown beside its caret for a moment after it moves. */
  label: string;
  color: AvatarIdentity;
  anchor: Y.RelativePosition;
  head: Y.RelativePosition;
  /** When it last moved, in ms: a new value shows the label again. */
  movedAt: number;
};

/** The selection this editor shows, as offsets into its text. */
export type LocalSelection = { anchor: number; head: number };

/** Sets the other devices' cursors the editor shows. */
export const setRemoteCursors = StateEffect.define<readonly RemoteCursor[]>();

/** The device's color, from the identity tokens, as the caret and its selection paint it. */
const colorStyle = (color: AvatarIdentity) => `--peer-color: var(--identity-${color})`;

class CaretWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly color: AvatarIdentity,
    private readonly movedAt: number,
  ) {
    super();
  }

  eq(other: CaretWidget) {
    return (
      other.label === this.label && other.color === this.color && other.movedAt === this.movedAt
    );
  }

  toDOM() {
    const caret = document.createElement("span");
    caret.className = "cm-peer-caret";
    caret.setAttribute("style", colorStyle(this.color));
    // The devices list names who is here; this only shows where, so screen readers skip it.
    caret.setAttribute("aria-hidden", "true");
    // Drawn by CSS, so the name is never text in the editor's content for anything to read.
    caret.dataset.label = this.label;
    return caret;
  }

  ignoreEvent() {
    return true;
  }
}

/**
 * Where `position` sits in `text` now, clamped to the editor's text; null if it isn't in it. A
 * position of a kind Yjs can't resolve throws there: one device's caret mustn't break the editor.
 */
function offsetOf(position: Y.RelativePosition, text: Y.Text, length: number): number | null {
  const doc = text.doc;
  if (!doc) return null;
  try {
    const absolute = Y.createAbsolutePositionFromRelativePosition(position, doc);
    if (!absolute || absolute.type !== text) return null;
    return Math.min(absolute.index, length);
  } catch {
    return null;
  }
}

function decorate(state: EditorState, cursors: readonly RemoteCursor[]): DecorationSet {
  const text = state.facet(ySyncFacet)?.ytext;
  if (!text) return Decoration.none;
  const length = state.doc.length;
  const ranges: Range<Decoration>[] = [];
  for (const cursor of cursors) {
    const anchor = offsetOf(cursor.anchor, text, length);
    const head = offsetOf(cursor.head, text, length);
    if (anchor === null || head === null) continue;
    const from = Math.min(anchor, head);
    const to = Math.max(anchor, head);
    if (from < to) {
      // Text typed at its end joins it, as Yjs places the position.
      const mark = Decoration.mark({
        inclusiveEnd: true,
        class: "cm-peer-selection",
        attributes: { style: colorStyle(cursor.color) },
      });
      ranges.push(mark.range(from, to));
    }
    const widget = new CaretWidget(cursor.label, cursor.color, cursor.movedAt);
    // After text typed here at it, as Yjs places the position, so mapping and reading agree.
    ranges.push(Decoration.widget({ widget, side: 1 }).range(head));
  }
  return Decoration.set(ranges, true);
}

const cursorsField = StateField.define<{
  cursors: readonly RemoteCursor[];
  decorations: DecorationSet;
}>({
  create: () => ({ cursors: [], decorations: Decoration.none }),
  update(value, tr) {
    let { cursors } = value;
    for (const effect of tr.effects) if (effect.is(setRemoteCursors)) cursors = effect.value;
    // A change from the shared text is in it already, so positions are read from it again. This
    // editor's own change reaches the shared text only after the transaction: mapped through.
    const fromShared = tr.annotation(ySyncAnnotation) !== undefined;
    if (cursors !== value.cursors || (tr.docChanged && fromShared)) {
      return { cursors, decorations: decorate(tr.state, cursors) };
    }
    if (!tr.docChanged) return value;
    return { cursors, decorations: value.decorations.map(tr.changes) };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/** Shows the other devices' carets and selections, each in its device's color. */
export const remoteCursors = [cursorsField];
