import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { closeCodeBlock, continueList, removeListMarker } from "./markdown-keys";
import { markdownSyntax } from "./markdown-syntax";

/**
 * Runs `command` with the caret at `|` in `text`; the text and caret after, or null if it passed.
 */
function run(command: Command, text: string): string | null {
  const caret = text.indexOf("|");
  let state = EditorState.create({
    doc: text.replace("|", ""),
    selection: EditorSelection.cursor(caret),
    extensions: [markdownSyntax],
  });
  const dispatch = (tr: Transaction) => {
    state = tr.state;
  };
  // Commands read only `state` and `dispatch` from the view.
  const handled = command({ state, dispatch } as unknown as EditorView);
  if (!handled) return null;
  const head = state.selection.main.head;
  const doc = state.doc.toString();
  return `${doc.slice(0, head)}|${doc.slice(head)}`;
}

describe("closeCodeBlock", () => {
  it("closes a code block opened on the caret's line, with the caret inside", () => {
    expect(run(closeCodeBlock, "```|")).toBe("```\n|\n```\n");
    expect(run(closeCodeBlock, "text\n```js|")).toBe("text\n```js\n|\n```\n");
  });

  it("keeps the opening fence's indent", () => {
    expect(run(closeCodeBlock, "  ```|")).toBe("  ```\n  |\n  ```\n");
  });

  it("closes a tilde fence, and a longer fence, with the same fence", () => {
    expect(run(closeCodeBlock, "~~~|")).toBe("~~~\n|\n~~~\n");
    expect(run(closeCodeBlock, "````md|")).toBe("````md\n|\n````\n");
  });

  it("keeps a block opened in a list item or quote inside it", () => {
    expect(run(closeCodeBlock, "- ```|")).toBe("- ```\n  |\n  ```\n");
    expect(run(closeCodeBlock, "1. ~~~py|")).toBe("1. ~~~py\n   |\n   ~~~\n");
    expect(run(closeCodeBlock, "> ```|")).toBe("> ```\n> |\n> ```\n");
    expect(run(closeCodeBlock, "> - ```|")).toBe("> - ```\n>   |\n>   ```\n");
    expect(run(closeCodeBlock, "- > ```|")).toBe("- > ```\n  > |\n  > ```\n");
    expect(run(closeCodeBlock, "1. > ~~~|")).toBe("1. > ~~~\n   > |\n   > ~~~\n");
  });

  it("adds a line after a block that ends the text, to go on writing below it", () => {
    expect(run(closeCodeBlock, "```|")).toBe("```\n|\n```\n");
    expect(run(closeCodeBlock, "```|\nafter")).toBe("```\n|\n```\nafter");
  });

  it("leaves text after the new block outside it", () => {
    expect(run(closeCodeBlock, "```|\nafter")).toBe("```\n|\n```\nafter");
  });

  it("leaves Enter alone on a fence that closes a block", () => {
    expect(run(closeCodeBlock, "```\ncode\n```|")).toBeNull();
  });

  it("leaves Enter alone on a block that is already closed", () => {
    expect(run(closeCodeBlock, "```|\ncode\n```")).toBeNull();
  });

  it("leaves Enter alone away from a fence", () => {
    expect(run(closeCodeBlock, "plain|")).toBeNull();
    expect(run(closeCodeBlock, "``|`")).toBeNull();
    expect(run(closeCodeBlock, "say ```|")).toBeNull();
  });
});

describe("continueList", () => {
  it("continues a bulleted list with the same marker and indent", () => {
    expect(run(continueList, "- one|")).toBe("- one\n- |");
    expect(run(continueList, "* one|")).toBe("* one\n* |");
    expect(run(continueList, "  + one|")).toBe("  + one\n  + |");
  });

  it("continues a list below a fence none closes, which isn't code", () => {
    expect(run(continueList, "```\n- one|")).toBe("```\n- one\n- |");
  });

  it("numbers the next item of an ordered list", () => {
    expect(run(continueList, "1. one|")).toBe("1. one\n2. |");
    expect(run(continueList, "9) nine|")).toBe("9) nine\n10) |");
  });

  it("starts the next task unticked", () => {
    expect(run(continueList, "- [x] done|")).toBe("- [x] done\n- [ ] |");
  });

  it("continues a quote, and a list inside one", () => {
    expect(run(continueList, "> said|")).toBe("> said\n> |");
    expect(run(continueList, "> - one|")).toBe("> - one\n> - |");
  });

  it("splits an item at the caret", () => {
    expect(run(continueList, "- one| two")).toBe("- one\n- | two");
  });

  it("ends the list on an empty item", () => {
    expect(run(continueList, "- one\n- |")).toBe("- one\n|");
    expect(run(continueList, "> - one\n> - |")).toBe("> - one\n> |");
  });

  it("leaves Enter alone on an empty quote line, so it ends the quote", () => {
    expect(run(continueList, "> said\n> |")).toBeNull();
  });

  it("leaves Enter alone outside lists and quotes", () => {
    expect(run(continueList, "plain|")).toBeNull();
    expect(run(continueList, "-5 degrees|")).toBeNull();
    expect(run(continueList, "**bold**|")).toBeNull();
  });

  it("leaves Enter alone with the caret in the marker", () => {
    expect(run(continueList, "-| one")).toBeNull();
  });

  it("leaves Enter alone on a thematic break", () => {
    expect(run(continueList, "- - -|")).toBeNull();
    expect(run(continueList, "* * *|")).toBeNull();
  });

  it("leaves Enter alone in code", () => {
    expect(run(continueList, "```\n- not a list|\n```")).toBeNull();
  });
});

describe("removeListMarker", () => {
  it("removes the marker right before the caret, keeping the text", () => {
    expect(run(removeListMarker, "- |one")).toBe("|one");
    expect(run(removeListMarker, "> 1. |one")).toBe("> |one");
  });

  it("leaves Backspace alone anywhere else", () => {
    expect(run(removeListMarker, "- o|ne")).toBeNull();
    expect(run(removeListMarker, "> |said")).toBeNull();
    expect(run(removeListMarker, "plain|")).toBeNull();
  });
});
