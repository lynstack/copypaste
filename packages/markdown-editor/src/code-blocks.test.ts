// @vitest-environment jsdom
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, type Decoration, type ViewUpdate } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codeBlockView } from "./code-blocks.ts";
import { markdownSyntax } from "./markdown-syntax.ts";

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

function viewOf(doc: string, selection: EditorSelection = EditorSelection.single(0)) {
  const state = EditorState.create({
    doc,
    selection,
    extensions: [EditorState.allowMultipleSelections.of(true), markdownSyntax, codeBlockView],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const view = new EditorView({ state, parent: document.body });
  views.push(view);
  return view;
}

function decorationsOf(view: EditorView) {
  const plugin = view.plugin(codeBlockView);
  if (!plugin) throw new Error("No code blocks in this view");
  return plugin.decorations;
}

/** Each styled line's text and classes, in order. */
function styledLines(view: EditorView) {
  const styled: [string, string][] = [];
  decorationsOf(view).between(0, view.state.doc.length, (from, to, decoration: Decoration) => {
    if (decoration.spec.class)
      styled.push([view.state.doc.lineAt(from).text, decoration.spec.class]);
  });
  return styled;
}

/** The text each hidden range covers, in order. */
function hiddenText(view: EditorView) {
  const texts: string[] = [];
  decorationsOf(view).between(0, view.state.doc.length, (from, to, decoration: Decoration) => {
    if (!decoration.spec.class) texts.push(view.state.sliceDoc(from, to));
  });
  return texts;
}

describe("a code block's fences", () => {
  // As measured in Obsidian: the block reveals from its opening fence's line start to its
  // closing fence's end, both included.
  const doc = "text\n```js\nconst x\n```\nafter";
  const fences = ["```js", "```"];

  it.each([
    ["at the end of the line above", 4, fences],
    ["at the start of the opening fence's line", 5, []],
    ["in the code", 13, []],
    ["at the end of the closing fence", 22, []],
    ["at the start of the line below", 23, fences],
  ])("hide or show with the caret %s", (_case, caret, hidden) => {
    expect(hiddenText(viewOf(doc, EditorSelection.single(caret)))).toEqual(hidden);
  });

  it.each([
    ["ends before the block", EditorSelection.single(0, 4), fences],
    ["reaches the block", EditorSelection.single(0, 5), []],
    ["passes over the block", EditorSelection.single(0, doc.length), []],
    [
      "has another range in the block",
      EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(13)]),
      [],
    ],
  ])("hide or show under a selection that %s", (_case, selection, hidden) => {
    expect(hiddenText(viewOf(doc, selection))).toEqual(hidden);
  });

  it("stay drawn as they were through a change of nothing they show", () => {
    const view = viewOf(doc, EditorSelection.single(doc.length));
    const drawn = decorationsOf(view);
    view.dispatch({});
    expect(decorationsOf(view)).toBe(drawn);
  });

  it("hide again once the caret leaves the block", () => {
    const view = viewOf(doc, EditorSelection.single(13));
    view.dispatch({ selection: { anchor: doc.length } });
    expect(hiddenText(view)).toEqual(fences);
  });

  it("hide after a list marker, leaving the marker", () => {
    const view = viewOf("- ```\n  x\n  ```\nafter", EditorSelection.single(20));
    expect(hiddenText(view)).toEqual(["```", "```"]);
  });
});

describe("a code block's lines", () => {
  it("keep their fences' lines as the box's top and bottom edges, hidden or not", () => {
    const doc = "a\n```\nlet a\n```\nb";
    const lines = [
      ["```", "cm-md-block cm-md-block-start"],
      ["let a", "cm-md-block"],
      ["```", "cm-md-block cm-md-block-end"],
    ];
    expect(styledLines(viewOf(doc))).toEqual(lines);
    expect(styledLines(viewOf(doc, EditorSelection.single(4)))).toEqual(lines);
  });

  it("stay text after a fence none closes", () => {
    const view = viewOf("a\n```\nlet a\nb");
    expect(styledLines(view)).toEqual([]);
    expect(hiddenText(view)).toEqual([]);
  });
});

describe("drawing a long code block", () => {
  const lines = 5000;
  const doc = `a\n\`\`\`\n${Array.from({ length: lines }, (_, i) => `line ${i}`).join("\n")}\n\`\`\`\nb`;

  it("styles only the lines in view", () => {
    const styled = styledLines(viewOf(doc)).length;
    expect(styled).toBeGreaterThan(0);
    expect(styled).toBeLessThan(lines / 2);
  });

  it("keeps styling only the lines in view as text is typed", async () => {
    const view = viewOf(doc);
    view.dispatch({ changes: { from: 1, insert: "x" }, userEvent: "input.type" });
    view.dispatch({ changes: { from: view.state.doc.length, insert: "y" } });
    // The view parses an edit within a time budget and the rest in the background, which
    // redraws the block once it reaches the closing fence: on a busy machine, later.
    await vi.waitFor(() => expect(styledLines(view).length).toBeGreaterThan(0));
    expect(styledLines(view).length).toBeLessThan(lines / 2);
  });

  /** Scrolls `view` to its line `number`, as CodeMirror would report the viewport after it. */
  function scrollTo(view: EditorView, number: number) {
    const plugin = view.plugin(codeBlockView);
    if (!plugin) throw new Error("No code blocks in this view");
    // jsdom lays nothing out, so the scroll is the viewport CodeMirror would report after it.
    const line = view.state.doc.line(number);
    const scrolled = { state: view.state, visibleRanges: [{ from: line.from, to: line.to }] };
    plugin.update({
      startState: view.state,
      state: view.state,
      view: scrolled,
      docChanged: false,
      selectionSet: false,
      viewportChanged: true,
    } as unknown as ViewUpdate);
  }

  it("styles the lines scrolled into view", () => {
    const view = viewOf(doc);
    scrollTo(view, 4000);
    expect(styledLines(view)).toEqual([["line 3997", "cm-md-block"]]);
  });

  it("draws nothing of a block scrolled out of view", () => {
    const text = `\`\`\`\nfirst\n\`\`\`\n${doc}`;
    const view = viewOf(text, EditorSelection.single(text.length));
    scrollTo(view, 4003);
    expect(styledLines(view)).toEqual([["line 3997", "cm-md-block"]]);
    // The long block's fences alone: the first block's are out of view.
    expect(hiddenText(view)).toEqual(["```", "```"]);
  });
});
