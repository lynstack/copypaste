import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";

/** A line of the text on screen, and how far under the window's top it starts, in px. */
type Anchor = { pos: number; top: number };

/** How far under the window's top the line at `pos` starts, in px. */
const topOf = (view: EditorView, pos: number) => view.lineBlockAt(pos).top + view.documentTop;

/**
 * The first line under `cover` px of the window's top; null while the text's own top is there,
 * when nothing above what is on screen can change.
 */
function anchorOf(view: EditorView, cover: number): Anchor | null {
  const top = view.documentTop;
  if (top >= cover) return null;
  const { from } = view.lineBlockAtHeight(cover - top);
  return { pos: from, top: topOf(view, from) };
}

/**
 * Keeps the lines on screen where they are when the text above them changes (another device
 * types there) in an editor the page scrolls that doesn't hold focus: the page is scrolled by as
 * much as the text above grew or shrank. CodeMirror does so itself for an editor that holds
 * focus or scrolls its own text, and leaves any other alone, for pages where the editor isn't
 * what the person reads; here it is. `coverTop` is how much of the window's top is covered, in
 * px, which the line kept in place is the first under.
 */
export const steadyScroll = (coverTop: () => number) =>
  ViewPlugin.fromClass(
    class {
      /** The line to keep in place, as last seen; null with the text's top on screen. */
      anchor: Anchor | null = null;
      /**
       * The line as seen before the changes that wait to be settled, where they have moved it
       * to in the text; null while none waits.
       */
      unsettled: Anchor | null = null;

      constructor(readonly view: EditorView) {
        window.addEventListener("scroll", this.see, { passive: true });
        view.requestMeasure({ key: this.see, read: this.see });
      }

      see = () => {
        this.anchor = anchorOf(this.view, coverTop());
      };

      /** Scrolls the page by as far as `line` has moved on screen, then sees the text anew. */
      settle(line: Anchor) {
        this.unsettled = null;
        const moved = topOf(this.view, line.pos) - line.top;
        if (Math.abs(moved) > 1) window.scrollBy(0, moved);
        this.see();
      }

      update(update: ViewUpdate) {
        const { view } = update;
        const seen = this.unsettled ?? this.anchor;
        if (!update.docChanged || view.hasFocus || !seen) {
          view.requestMeasure({ key: this.see, read: this.see });
          return;
        }
        const line = { ...seen, pos: update.changes.mapPos(seen.pos, 1) };
        this.unsettled = line;
        // Once CodeMirror has measured the changes, and scrolled for them where it does: what
        // is left to scroll is read from where the line is by then, before the page is drawn.
        // The changes that came since the last measure are settled together, by the last one.
        view.requestMeasure({
          key: this,
          read: () => null,
          write: () => queueMicrotask(() => this.settle(line)),
        });
      }

      destroy() {
        window.removeEventListener("scroll", this.see);
      }
    },
  );
