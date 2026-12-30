import { EditorSelection } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { pasteInBlocks } from "./block-paste.ts";
import { textKeys } from "./markdown-keys.ts";
import { marked, paste, stateOf } from "../test/commands.ts";

// [case, text before, text pasted, text after]. Each is what Obsidian 1.16.2 gave for it, but
// those marked "ours".
describe("a paste in a quote", () => {
  it.each([
    ["quotes each line", "> a|", "x\ny\nz", "> ax\n> y\n> z|"],
    ["marks a blank line with no space after it", "> a|", "x\n\ny", "> ax\n>\n> y|"],
    ["leaves the caret after the last line's marker", "> a|", "x\ny\n", "> ax\n> y\n> |"],
    ["repeats each marker of a quote in a quote", "> > a|", "x\ny", "> > ax\n> > y|"],
    ["puts a space after a marker with none", ">a|", "x\ny", ">ax\n> y|"],
    ["quotes a quote pasted again", "> |", "> x\n> y", "> > x\n> > y|"],
    ["takes the quote's markers alone from an item in it", "> - a|", "x\ny", "> - ax\n> y|"],
    ["replaces a selection", "> «ab»", "x\ny", "> x\n> y|"],
    ["quotes code too", "> ```\n> a|\n> ```", "x\ny", "> ```\n> ax\n> y|\n> ```"],
    ["leaves one line as it is", "> a|", "x", "> ax|"],
    ["leaves text before the marker unquoted", "|> a", "x\ny", "x\ny|> a"],
    ["leaves a line that goes on without a marker", "> a\nb|", "x\ny", "> a\nbx\ny|"],
    ["leaves a > that is code", "```\n> a|\n```", "x\ny", "```\n> ax\ny|\n```"],
    // Ours: not measured.
    ["quotes from right after the marker", ">|a", "x\ny", ">x\n> y|a"],
    [
      "leaves a > that is code in a quote",
      "> ```\n> > a|\n> ```",
      "x\ny",
      "> ```\n> > ax\n> y|\n> ```",
    ],
    ["quotes at each caret, by its own line", "> a|\n\nb|", "x\ny", "> ax\n> y|\n\nbx\ny|"],
  ])("%s", (_case, before, pasted, after) => {
    expect(paste(before, pasted, textKeys)).toBe(after);
  });
});

describe("a list pasted after an item's marker", () => {
  it.each([
    ["goes on with that item", "- |", "- x\n- y", "- x\n- y|"],
    ["keeps the marker there, of whatever kind", "- |", "1. x", "- x|"],
    ["keeps the number there", "1. |", "- x", "1. x|"],
    ["is numbered on from it", "3. |", "1. x\n2. y", "3. x\n4. y|"],
    ["keeps the box there", "- [ ] |", "- [ ] x\n- [ ] y", "- [ ] x\n- [ ] y|"],
    ["leaves an item's box where it pastes none", "- [ ] |", "- x\n- y", "- [ ] x\n- y|"],
    ["brings its box where there is none", "- |", "- [x] x", "- [x] x|"],
    ["leaves out the indent of its first item", "- |", "  - x\n  - y", "- x\n  - y|"],
    ["goes before the item's text", "- |ab", "- x", "- x|ab"],
    ["replaces the item's text", "- «ab» c", "- x", "- x| c"],
    ["goes on in a nested item", "- a\n\t- |", "- x\n\t- y", "- a\n\t- x\n\t- y|"],
    ["goes on in a quote", "> - |", "- x\n- y", "> - x\n> - y|"],
    ["keeps a heading pasted", "- |", "# x", "- # x|"],
    ["is text after an item's text", "- a|", "- x\n- y", "- a- x\n- y|"],
    ["is text in a heading", "# |", "- x", "# - x|"],
    // Ours: Obsidian takes the marker in code too, and wasn't measured with a quote.
    ["is code in a code block", "```\n- |\n```", "- x", "```\n- - x|\n```"],
    ["keeps the marker of a quote pasted", "- |", "> - x", "- > - x|"],
  ])("%s", (_case, before, pasted, after) => {
    expect(paste(before, pasted, textKeys)).toBe(after);
  });
});

describe("pasteInBlocks", () => {
  it.each(["input.type", "input.drop", undefined])(
    "leaves an edit that is no paste as it came: %s",
    (userEvent) => {
      const state = stateOf("> a|", pasteInBlocks);
      expect(marked(state.update(state.replaceSelection("x\ny"), { userEvent }).state)).toBe(
        "> ax\ny|",
      );
    },
  );

  it("keeps which caret is the main one", () => {
    const state = stateOf("> a|\n\n> b", pasteInBlocks);
    const selection = EditorSelection.create(
      [EditorSelection.cursor(3), EditorSelection.cursor(8)],
      1,
    );
    const both = state.update({ selection }).state;
    const after = both.update(both.replaceSelection("x\ny"), { userEvent: "input.paste" }).state;
    expect(marked(after)).toBe("> ax\n> y|\n\n> bx\n> y|");
    expect(after.selection.mainIndex).toBe(1);
  });
});
