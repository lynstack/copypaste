// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { steadyScroll } from "./steady-scroll";

/** Each line's height in the page these tests lay out, in px. */
const LINE = 20;
/** What covers the window's top, in px: a toolbar a line and a half tall. */
const COVER = 30;
const TEXT = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

/**
 * An editor the page scrolls, laid out as jsdom can't: every line `LINE` px tall, the text's top
 * `scrolled` px above the window's, which `scrollBy` moves. `focused` says whether it holds focus.
 */
function editorIn(page: { scrolled: number; focused?: boolean }) {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc: TEXT, extensions: [steadyScroll(() => COVER)] }),
  });
  views.push(view);
  const lineAt = (pos: number) => view.state.doc.lineAt(pos);
  const block = (line: { number: number; from: number }) =>
    ({ from: line.from, top: (line.number - 1) * LINE }) as ReturnType<EditorView["lineBlockAt"]>;
  vi.spyOn(view, "documentTop", "get").mockImplementation(() => -page.scrolled);
  vi.spyOn(view, "hasFocus", "get").mockImplementation(() => page.focused ?? false);
  vi.spyOn(view, "lineBlockAt").mockImplementation((pos) => block(lineAt(pos)));
  vi.spyOn(view, "lineBlockAtHeight").mockImplementation((height) =>
    block(view.state.doc.line(Math.floor(height / LINE) + 1)),
  );
  const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation((...by: unknown[]) => {
    page.scrolled += by[1] as number;
  });
  /**
   * The page drawn again: CodeMirror, which asked for the frame first, has measured what waited
   * for it, and what that left to do is done.
   */
  const drawn = () => new Promise((frame) => requestAnimationFrame(frame));
  /** The person scrolls the page to `scrolled`. */
  const scrollTo = (scrolled: number) => {
    page.scrolled = scrolled;
    window.dispatchEvent(new Event("scroll"));
  };
  const insert = (from: number, text: string) => view.dispatch({ changes: { from, insert: text } });
  /** The line under the cover, by its text: the one a reader's eye is on. */
  const reading = () => view.state.doc.line(Math.floor((page.scrolled + COVER) / LINE) + 1).text;
  return { view, scrollBy, drawn, scrollTo, insert, reading };
}

describe("steadyScroll", () => {
  it("scrolls the page by what a change above the lines on screen added", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    expect(editor.reading()).toBe("line 22");
    editor.insert(0, "one\ntwo\n");
    await editor.drawn();
    expect(editor.scrollBy.mock.calls).toEqual([[0, 2 * LINE]]);
    expect(editor.reading()).toBe("line 22");
  });

  it("scrolls back by what a change above took away", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    editor.view.dispatch({ changes: { from: 0, to: TEXT.indexOf("line 4") } });
    await editor.drawn();
    expect(editor.scrollBy.mock.calls).toEqual([[0, -3 * LINE]]);
    expect(editor.reading()).toBe("line 22");
  });

  it.each([
    ["a change under the lines on screen", { scrolled: 400 }, TEXT.length],
    ["an editor that holds focus, which CodeMirror scrolls", { scrolled: 400, focused: true }, 0],
    ["the text's top on screen, under what covers the window", { scrolled: -COVER }, 0],
  ])("leaves the page alone for %s", async (_case, page, at) => {
    const editor = editorIn(page);
    await editor.drawn();
    editor.insert(at, "\none\ntwo\n");
    await editor.drawn();
    expect(editor.scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls once the text's top goes one px under what covers the window", async () => {
    const page = { scrolled: 0 };
    const editor = editorIn(page);
    editor.scrollTo(1 - COVER);
    editor.insert(0, "one\n");
    await editor.drawn();
    expect(editor.scrollBy.mock.calls).toEqual([[0, LINE]]);
  });

  it("scrolls only what CodeMirror left, where it scrolled for the change itself", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    editor.insert(0, "one\ntwo\n");
    // As CodeMirror does: after what was asked to be measured is written, while it measures.
    editor.view.requestMeasure({
      read: () => null,
      write: () => {
        page.scrolled += 2 * LINE;
      },
    });
    await editor.drawn();
    expect(editor.scrollBy).not.toHaveBeenCalled();
    expect(editor.reading()).toBe("line 22");
  });

  it("ignores a move of one px, as rounding gives", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    editor.insert(0, "one\n");
    page.scrolled += LINE - 1;
    await editor.drawn();
    expect(editor.scrollBy).not.toHaveBeenCalled();
    editor.insert(0, "two\n");
    page.scrolled += LINE - 2;
    await editor.drawn();
    expect(editor.scrollBy.mock.calls).toEqual([[0, 2]]);
  });

  it("scrolls once for the changes that came before the page was drawn again", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    editor.insert(0, "one\n");
    editor.insert(0, "two\nthree\n");
    await editor.drawn();
    expect(editor.scrollBy.mock.calls).toEqual([[0, 3 * LINE]]);
    expect(editor.reading()).toBe("line 22");
  });

  it("keeps the lines the person scrolled to since", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    editor.scrollTo(600);
    expect(editor.reading()).toBe("line 32");
    editor.insert(TEXT.indexOf("line 25"), "one\n");
    await editor.drawn();
    expect(editor.scrollBy.mock.calls).toEqual([[0, LINE]]);
    expect(editor.reading()).toBe("line 32");
  });

  it("keeps the lines on screen after a change it scrolled for", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    editor.insert(0, "one\n");
    await editor.drawn();
    editor.insert(0, "two\n");
    await editor.drawn();
    expect(editor.scrollBy.mock.calls).toEqual([
      [0, LINE],
      [0, LINE],
    ]);
    expect(editor.reading()).toBe("line 22");
  });

  it("stops following the page's scroll once the editor is gone", async () => {
    const page = { scrolled: 400 };
    const editor = editorIn(page);
    await editor.drawn();
    const read = vi.spyOn(editor.view, "lineBlockAtHeight");
    editor.view.destroy();
    read.mockClear();
    window.dispatchEvent(new Event("scroll"));
    expect(read).not.toHaveBeenCalled();
  });
});
