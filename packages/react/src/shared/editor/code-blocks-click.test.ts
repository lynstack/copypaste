// @vitest-environment jsdom
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codeBlockView } from "./code-blocks";
import { markdownSyntax } from "./markdown-syntax";

const LINE_HEIGHT = 20;

/** An editor on `doc` whose drawn lines stack `LINE_HEIGHT` apart, as jsdom lays out none. */
function editorOn(doc: string) {
  const state = EditorState.create({ doc, extensions: [markdownSyntax, codeBlockView] });
  ensureSyntaxTree(state, doc.length, Infinity);
  const view = new EditorView({
    state,
    parent: document.body.appendChild(document.createElement("div")),
  });
  const lines = () => [...view.contentDOM.querySelectorAll(".cm-line")];
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = lines().indexOf(this) * LINE_HEIGHT;
    return DOMRect.fromRect({ y: top, width: 100, height: LINE_HEIGHT });
  });
  /** Presses the mouse on the drawn line reading `text`, or `rowsBelowEnd` lines below the last. */
  const press = (at: { text: string } | { rowsBelowEnd: number }) => {
    const drawn = lines();
    const row =
      "text" in at
        ? drawn.findIndex((line) => line.textContent === at.text)
        : drawn.length - 1 + at.rowsBelowEnd;
    const target = "text" in at ? drawn[row] : view.contentDOM;
    const event = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientY: row * LINE_HEIGHT + LINE_HEIGHT / 2,
    });
    target?.dispatchEvent(event);
  };
  return { view, press };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("a click around a code block that ends the text", () => {
  const doc = "intro\n```\naaa\nbbb\nccc\n```";

  it("leaves the text alone on any of the block's lines", () => {
    const { view, press } = editorOn(doc);
    for (const text of ["aaa", "bbb", "ccc"]) press({ text });
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("adds a line below the block", () => {
    const { view, press } = editorOn(doc);
    press({ rowsBelowEnd: 1 });
    expect(view.state.doc.toString()).toBe(`${doc}\n`);
  });
});
