// @vitest-environment jsdom
import { ensureSyntaxTree } from "@codemirror/language";
import { Compartment, EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COPIED_SHOWN_MS, COPY_FAILED_SHOWN_MS, fenceLanguage } from "./code-flair.ts";
import { formattedMarkdown } from "./live-preview.ts";
import { markdownSyntax } from "./markdown-syntax.ts";
import type { EditorPhrase } from "./phrases.ts";

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

const WORDS: Record<EditorPhrase, string> = {
  Copy: "Sao chép",
  Copied: "Đã sao chép",
  "Couldn't copy": "Không sao chép được",
};

function viewOf(doc: string, caret = doc.length) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(caret),
    extensions: [markdownSyntax, formattedMarkdown, EditorState.phrases.of(WORDS)],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const view = new EditorView({ state, parent: document.body });
  views.push(view);
  return view;
}

const flairs = (view: EditorView) =>
  Array.from(view.contentDOM.querySelectorAll<HTMLButtonElement>("button.cm-md-code-flair"));

function flairOf(view: EditorView) {
  const [flair, ...more] = flairs(view);
  if (!flair || more.length > 0) throw new Error("Not one flair");
  return flair;
}

/** Stubs the clipboard, resolving or refusing each write. */
function clipboard(works: boolean) {
  const writeText = vi.fn(() => (works ? Promise.resolve() : Promise.reject(new Error("denied"))));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  return writeText;
}

describe("fenceLanguage", () => {
  it.each([
    ["```js", "js"],
    ["```  python extra", "python"],
    ["~~~~ts", "ts"],
    ["```", ""],
    ["````", ""],
  ])("reads %j as %j", (fence, language) => {
    expect(fenceLanguage(fence)).toBe(language);
  });
});

describe("a code block's flair", () => {
  const doc = "```js\nconst a = 1\n```\nafter";

  it("names the block's language, in place of its fence, as a button that copies", () => {
    const flair = flairOf(viewOf(doc));
    expect(flair.textContent).toBe("JavaScript");
    expect(flair.getAttribute("aria-label")).toBe("Sao chép");
    expect(flair.tabIndex).toBe(-1);
  });

  it("shows an icon for a block that names no language", () => {
    const flair = flairOf(viewOf("```\nx\n```\nafter"));
    expect(flair.textContent).toBe("");
    expect(flair.querySelectorAll("svg.cm-md-code-flair-icon")).toHaveLength(1);
  });

  it("names its button anew when the editor's language changes", () => {
    const words = new Compartment();
    const state = EditorState.create({
      doc,
      selection: EditorSelection.single(doc.length),
      extensions: [markdownSyntax, formattedMarkdown, words.of(EditorState.phrases.of(WORDS))],
    });
    const view = new EditorView({ state, parent: document.body });
    views.push(view);
    view.dispatch({ effects: words.reconfigure([]) });
    expect(flairOf(view).getAttribute("aria-label")).toBe("Copy");
  });

  it("isn't drawn while the caret is in the block, where its fence shows", () => {
    expect(flairs(viewOf(doc, 8))).toEqual([]);
  });

  it("copies the block's code, and says so for a moment", async () => {
    vi.useFakeTimers();
    const writeText = clipboard(true);
    const view = viewOf(doc);
    flairOf(view).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledExactlyOnceWith("const a = 1");
    expect(flairOf(view).textContent).toBe("Đã sao chép");
    await vi.advanceTimersByTimeAsync(COPIED_SHOWN_MS - 1);
    expect(flairOf(view).textContent).toBe("Đã sao chép");
    await vi.advanceTimersByTimeAsync(1);
    expect(flairOf(view).textContent).toBe("JavaScript");
  });

  it("says for longer when the clipboard refuses the code", async () => {
    vi.useFakeTimers();
    clipboard(false);
    const view = viewOf(doc);
    flairOf(view).click();
    await vi.advanceTimersByTimeAsync(COPY_FAILED_SHOWN_MS - 1);
    expect(flairOf(view).textContent).toBe("Không sao chép được");
    await vi.advanceTimersByTimeAsync(1);
    expect(flairOf(view).textContent).toBe("JavaScript");
  });

  it("starts its moment again when pressed again", async () => {
    vi.useFakeTimers();
    clipboard(true);
    const view = viewOf(doc);
    flairOf(view).click();
    await vi.advanceTimersByTimeAsync(COPIED_SHOWN_MS - 1);
    flairOf(view).click();
    await vi.advanceTimersByTimeAsync(COPIED_SHOWN_MS - 1);
    expect(flairOf(view).textContent).toBe("Đã sao chép");
  });

  it("keeps the caret where it was when pressed", () => {
    const view = viewOf(doc);
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    flairOf(view).dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    expect(view.state.selection.main.head).toBe(doc.length);
  });

  it("copies the block's code as it is now, after a change elsewhere", async () => {
    const writeText = clipboard(true);
    const view = viewOf(doc);
    view.dispatch({ changes: { from: 6, to: 11, insert: "let" } });
    flairOf(view).click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledExactlyOnceWith("let a = 1");
  });
});
