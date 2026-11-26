import { moveLineDown, moveLineUp } from "@codemirror/commands";
import { EditorSelection, EditorState, type TransactionSpec } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { backspaceAtBlock, codeBlockView, deleteAtBlock, selectCode } from "./code-blocks";
import { markdownSyntax } from "./markdown-syntax";

/** A parsed state of `text`, with the caret at `|` or the selection between two `|`. */
function stateOf(text: string) {
  const [anchor = 0, head = anchor] = [...text.matchAll(/\|/g)].map((m, i) => m.index - i);
  const doc = text.replaceAll("|", "");
  // Text this short is parsed whole as the state is made.
  return EditorState.create({
    doc,
    selection: EditorSelection.single(anchor, head),
    extensions: [markdownSyntax, codeBlockView],
  });
}

const shown = (state: EditorState) => {
  const { from, to } = state.selection.main;
  const doc = state.doc.toString();
  return from === to
    ? `${doc.slice(0, from)}|${doc.slice(from)}`
    : `${doc.slice(0, from)}|${doc.slice(from, to)}|${doc.slice(to)}`;
};

/** Runs `command` on `text`; the text and selection after, or null if it passed. */
function run(command: Command, text: string): string | null {
  let state = stateOf(text);
  const handled = command({
    state,
    dispatch: (tr: { state: EditorState }) => {
      state = tr.state;
    },
  } as unknown as EditorView);
  return handled ? shown(state) : null;
}

const after = (text: string, spec: TransactionSpec) => shown(stateOf(text).update(spec).state);

const block = "a\n```js\nlet a\n```\nb";

describe("deleting around a code block", () => {
  it("keeps Backspace at the start of the code from joining it to the fence", () => {
    expect(run(backspaceAtBlock, "```\n|let a\n```")).toBe("```\n|let a\n```");
    expect(
      after("```\n|let a\n```", { changes: { from: 3, to: 4 }, userEvent: "delete.backward" }),
    ).toBe("```\n|let a\n```");
  });

  it("removes the block with Backspace once its code is gone", () => {
    expect(run(backspaceAtBlock, "a\n```\n|\n```\nb")).toBe("a\n|\nb");
  });

  it("keeps Delete at the end of the code from joining it to the fence", () => {
    expect(run(deleteAtBlock, "```\nlet a|\n```")).toBe("```\nlet a|\n```");
    expect(run(deleteAtBlock, "a\n```\n|\n```\nb")).toBe("a\n|\nb");
    expect(
      after("```\nlet a|\n```", { changes: { from: 9, to: 10 }, userEvent: "delete.forward" }),
    ).toBe("```\nlet a|\n```");
  });

  it("keeps the browser's own input from reaching a fence", () => {
    const text = "a|\n```\nlet a\n```";
    expect(after(text, { changes: { from: 2, to: 6 }, userEvent: "input.type" })).toBe(text);
  });

  it("leaves the caret where it was when it cancels an edit", () => {
    const text = "a\n```\n|let a\n```";
    const spec = { changes: { from: 1, to: 6 }, selection: { anchor: 1 } };
    expect(after(text, { ...spec, userEvent: "delete.backward" })).toBe(text);
  });

  it("cancels a deletion that would reach across a fence", () => {
    const text = "a\n```\n|let a\n```";
    expect(after(text, { changes: { from: 0, to: 6 }, userEvent: "delete.backward" })).toBe(text);
    const before = "a|\n```\nlet a\n```";
    expect(after(before, { changes: { from: 1, to: 9 }, userEvent: "delete.forward" })).toBe(
      before,
    );
  });

  it("lets text be typed at either end of the code", () => {
    const text = "```\n|let a\n```";
    expect(after(text, { changes: { from: 4, insert: "x" }, userEvent: "input.type" })).toBe(
      "```\n|xlet a\n```",
    );
    expect(after(text, { changes: { from: 9, insert: "\nb" }, userEvent: "input" })).toBe(
      "```\n|let a\nb\n```",
    );
  });

  it("takes both fences when a deleted selection takes one, leaving the code as text", () => {
    const selected = stateOf("a\n```js\nlet |a\n```|\nb");
    const deleted = selected.update({
      changes: { from: 12, to: 17 },
      userEvent: "delete.selection",
    });
    expect(deleted.state.doc.toString()).toBe("a\nlet \nb");
  });

  it("lets a selection be deleted whole, fences and all", () => {
    const all = stateOf("|a\n```\nx\n```|");
    const deleted = all.update({ changes: { from: 0, to: 11 }, userEvent: "delete.selection" });
    expect(deleted.state.doc.toString()).toBe("");
  });

  it("moves into the block with Backspace just after it, taking an empty line along", () => {
    expect(run(backspaceAtBlock, "```\nx\n```\n|b")).toBe("```\nx|\n```\nb");
    expect(run(backspaceAtBlock, "```\nx\n```\n|\nb")).toBe("```\nx|\n```\nb");
  });

  it("keeps the empty last line, the way out below a block", () => {
    expect(run(backspaceAtBlock, "```\nx\n```\n|")).toBe("```\nx|\n```\n");
  });

  it("moves into the block with Delete just before it, taking an empty line along", () => {
    expect(run(deleteAtBlock, "a|\n```\nx\n```")).toBe("a\n```\n|x\n```");
    expect(run(deleteAtBlock, "a\n|\n```\nx\n```")).toBe("a\n```\n|x\n```");
  });

  it("leaves other text and read-only text to the usual keys", () => {
    expect(run(backspaceAtBlock, "plain|")).toBeNull();
    expect(run(deleteAtBlock, "|plain")).toBeNull();
    const state = stateOf("```\n|\n```");
    const readOnly = EditorState.create({
      doc: state.doc,
      selection: state.selection,
      extensions: [markdownSyntax, codeBlockView, EditorState.readOnly.of(true)],
    });
    expect(backspaceAtBlock({ state: readOnly, dispatch: () => {} } as unknown as EditorView)).toBe(
      false,
    );
  });
});

describe("typing next to a code block", () => {
  /** Types `text` one character at a time at the caret, as a keyboard does. */
  function type(text: string, chars: string) {
    let state = stateOf(text);
    for (const char of chars) {
      const at = state.selection.main.head;
      state = state.update({
        changes: { from: at, insert: char },
        selection: { anchor: at + char.length },
        userEvent: "input.type",
      }).state;
    }
    return shown(state);
  }

  it("keeps every character of a fence that pairs with one further down", () => {
    expect(type("|\npara\n\n```\nb\n```\n", "```js")).toBe("```js|\npara\n\n```\nb\n```\n");
  });

  it("leaves the caret on a closing fence typed by hand", () => {
    expect(type("```\nx\n``|", "`!")).toBe("```\nx\n```!|");
  });

  it("applies text from another device even where it changes a fence", () => {
    const state = stateOf("```\nx|\n```").update({ changes: { from: 0, to: 4 } }).state;
    expect(state.doc.toString()).toBe("x\n```");
  });

  it("cancels a moved line rather than leave a fence behind", () => {
    const one = "a\n```\nx|\n```\nb";
    expect(run(moveLineUp, one)).toBe(one);
    expect(run(moveLineDown, one)).toBe(one);
    const two = "a\n```\nx\ny|\n```\nb";
    expect(run(moveLineUp, two)).toBe("a\n```\ny|\nx\n```\nb");
    expect(run(moveLineDown, two)).toBe(two);
  });
});

describe("the caret around a code block", () => {
  const pointer = { userEvent: "select.pointer" } as const;

  it("lands in the code when a click lands on a hidden fence's edge", () => {
    expect(after(block, { selection: { anchor: 2 }, ...pointer })).toBe("a\n```js\n|let a\n```\nb");
    expect(after(block, { selection: { anchor: 17 }, ...pointer })).toBe(
      "a\n```js\nlet a|\n```\nb",
    );
  });

  it("goes on past a hidden fence when a key moves it out of the code", () => {
    const atStart = "a\n```js\n|let a\n```\nb";
    expect(after(atStart, { selection: { anchor: 2 }, userEvent: "select" })).toBe(
      "a|\n```js\nlet a\n```\nb",
    );
    const atEnd = "a\n```js\nlet a|\n```\nb";
    expect(after(atEnd, { selection: { anchor: 17 }, userEvent: "select" })).toBe(
      "a\n```js\nlet a\n```\n|b",
    );
  });

  it("lands in the code when a key that isn't a step out lands on a fence's edge", () => {
    const inLine = "a\n```js\nle|t a\n```\nb";
    expect(after(inLine, { selection: { anchor: 2 }, userEvent: "select" })).toBe(
      "a\n```js\n|let a\n```\nb",
    );
    expect(after(inLine, { selection: { anchor: 17 }, userEvent: "select" })).toBe(
      "a\n```js\nlet a|\n```\nb",
    );
  });

  it("stops a selection from inside the code at its edge", () => {
    const inside = "a\n```js\nl|et a\n```\nb";
    expect(after(inside, { selection: { anchor: 9, head: 17 }, userEvent: "select" })).toBe(
      "a\n```js\nl|et a|\n```\nb",
    );
    expect(after(inside, { selection: { anchor: 9, head: 2 }, userEvent: "select" })).toBe(
      "a\n```js\n|l|et a\n```\nb",
    );
    expect(after(inside, { selection: { anchor: 0, head: 19 }, userEvent: "select" })).toBe(
      "|a\n```js\nlet a\n```\nb|",
    );
  });

  it("selects the code with select all, then the whole text", () => {
    expect(run(selectCode, "a\n```\nle|t a\n```")).toBe("a\n```\n|let a|\n```");
    expect(run(selectCode, "a\n```\n|let a|\n```")).toBeNull();
    expect(run(selectCode, "a|\n```\nlet a\n```")).toBeNull();
  });
});
