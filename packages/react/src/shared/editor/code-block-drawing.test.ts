// @vitest-environment jsdom
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, type Decoration, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { codeLines } from "./code-block-drawing";
import { codeBlockView } from "./code-blocks";
import { markdownSyntax } from "./markdown-syntax";

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

function viewOf(doc: string, caret = 0) {
  const state = EditorState.create({
    doc,
    selection: { anchor: caret },
    extensions: [markdownSyntax, codeBlockView],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const view = new EditorView({ state, parent: document.body });
  views.push(view);
  return view;
}

/** The lines styled as code, from every source of decorations the view draws. */
function codeLineCount(view: EditorView) {
  let count = 0;
  for (const source of view.state.facet(EditorView.decorations)) {
    const set: DecorationSet = typeof source === "function" ? source(view) : source;
    set.between(0, view.state.doc.length, (_from, _to, decoration: Decoration) => {
      if (decoration.spec.class?.toString().includes("cm-md-block")) count++;
    });
  }
  return count;
}

describe("drawing a long code block", () => {
  const lines = 5000;
  const doc = `a\n\`\`\`\n${Array.from({ length: lines }, (_, i) => `line ${i}`).join("\n")}\n\`\`\`\nb`;

  it("styles only the code lines in view", () => {
    const view = viewOf(doc);
    const styled = codeLineCount(view);
    expect(styled).toBeGreaterThan(0);
    expect(styled).toBeLessThan(lines / 2);
  });

  it("keeps styling only the lines in view as text is typed", () => {
    const view = viewOf(doc);
    view.dispatch({ changes: { from: 1, insert: "x" }, userEvent: "input.type" });
    view.dispatch({ changes: { from: view.state.doc.length, insert: "y" } });
    const styled = codeLineCount(view);
    expect(styled).toBeGreaterThan(0);
    expect(styled).toBeLessThan(lines / 2);
  });
});

/** The code-line styles the view plugin draws: each styled line's text and its classes. */
function styledLines(view: EditorView) {
  const plugin = view.plugin(codeLines);
  if (!plugin) throw new Error("No code-line styles in this view");
  const styled: [string, string][] = [];
  plugin.decorations.between(0, view.state.doc.length, (from, _to, decoration: Decoration) => {
    styled.push([view.state.doc.lineAt(from).text, String(decoration.spec.class)]);
  });
  return styled;
}

describe("drawing a code block's lines", () => {
  const oneLine = "a\n```\nlet a\n```\nb";

  it("gives a tucked one-line block one line, both its top and bottom edge", () => {
    // The fences are hidden: the code line joins the opening fence's.
    expect(styledLines(viewOf(oneLine))).toEqual([
      ["```", "cm-md-block cm-md-block-start cm-md-block-end"],
    ]);
  });

  it("restyles a block once the caret leaves its fence and the fences hide", () => {
    const view = viewOf(oneLine, oneLine.indexOf("```"));
    expect(styledLines(view)).toEqual([
      ["```", "cm-md-block cm-md-block-start"],
      ["let a", "cm-md-block"],
      ["```", "cm-md-block cm-md-block-end"],
    ]);
    view.dispatch({ selection: { anchor: 0 } });
    expect(styledLines(view)).toEqual([["```", "cm-md-block cm-md-block-start cm-md-block-end"]]);
  });

  it("styles the code lines scrolled into view", () => {
    const lines = 5000;
    const doc = `a\n\`\`\`\n${Array.from({ length: lines }, (_, i) => `line ${i}`).join("\n")}\n\`\`\`\nb`;
    const view = viewOf(doc);
    const plugin = view.plugin(codeLines);
    if (!plugin) throw new Error("No code-line styles in this view");
    // jsdom lays nothing out, so the scroll is the viewport CodeMirror would report after it.
    const line = view.state.doc.line(4000);
    const scrolled = { state: view.state, visibleRanges: [{ from: line.from, to: line.to }] };
    plugin.update({
      startState: view.state,
      state: view.state,
      view: scrolled,
      viewportChanged: true,
    } as unknown as ViewUpdate);
    expect(styledLines(view)).toEqual([["line 3997", "cm-md-block"]]);
  });
});
