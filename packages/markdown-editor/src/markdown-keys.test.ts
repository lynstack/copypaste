import { EditorState, Transaction } from "@codemirror/state";
// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { indentListItems, outdentListItems } from "./list-items.ts";
import { keepListsNumbered } from "./list-numbers.ts";
import { FORMAT_COMMANDS } from "./markdown-format.ts";
import { continueLine, continueList, lineShiftsAt, markdownKeys } from "./markdown-keys.ts";
import { marked, ran, run, stateOf } from "../test/commands.ts";

// Each case is what Obsidian 1.15.1 gave for it.
describe("continueList", () => {
  it.each([
    // Items.
    ["starts the next bullet", "- a|", "- a\n- |"],
    ["keeps a bullet's character", "* a|", "* a\n* |"],
    ["splits an item at the caret", "- a|b", "- a\n- |b"],
    ["starts an item before the text, from after the marker", "- |a", "- \n- |a"],
    ["starts the next number", "1. a|", "1. a\n2. |"],
    ["counts on from a number of several digits", "19. a|", "19. a\n20. |"],
    ["keeps a number's parenthesis", "1) a|", "1) a\n2) |"],
    ["starts a task unchecked", "- [x] a|", "- [x] a\n- [ ] |"],
    ["keeps a nested item's indent", "- a\n\t- b|", "- a\n\t- b\n\t- |"],
    ["keeps a quote's marker before the item", "> - a|", "> - a\n> - |"],
    ["starts the next item from a line the item goes on to", "- a\n  b|", "- a\n  b\n- |"],
    // An item that has a list nested in it.
    ["starts that list's first item, from the item's end", "- a|\n\t- b", "- a\n\t- |\n\t- b"],
    ["starts a first task unchecked", "- a|\n\t- [x] b", "- a\n\t- [ ] |\n\t- [x] b"],
    ["splits the item itself from inside its text", "- a|b\n\t- b", "- a\n- |b\n\t- b"],
    // Empty items.
    ["removes an empty item's marker, ending the list", "- a\n- |", "- a\n|"],
    ["removes it between items", "- a\n- |\n- c", "- a\n|\n- c"],
    ["removes an empty task's marker", "- [ ] |", "|"],
    ["moves an empty nested item out one level", "- a\n\t- |", "- a\n- |"],
    ["keeps the quote of an empty item it ends", "> - a\n> - |", "> - a\n> |"],
    // Quotes.
    ["goes on quoting", "> a|", "> a\n> |"],
    ["goes on quoting after a heading, without it", "> # a|", "> # a\n> |"],
    ["ends a quote on an empty quoted line", "> a\n> |", "> a\n\n|"],
  ])("%s", (_case, before, after) => {
    expect(run(continueList, before)).toBe(after);
  });

  it.each([
    ["before the item's marker", "|- a"],
    ["inside the item's marker", "-| a"],
    ["before a quote's marker", "|> a"],
    ["in a paragraph", "abc|"],
    ["in a paragraph typed right after a list, which reads as its last item's", "- a\nb|"],
    ["in such a paragraph after a nested list", "- a\n\t- b\n\tc|"],
    ["in a heading", "# a|"],
    ["with a selection", "- a«b»c"],
    ["with several carets", "- a|\n- b|"],
    ["in a code block, whatever its lines start with", "```\n- a|\n```"],
    ["in a code block in an item", "- ```\n  x|\n  ```"],
    ["on a thematic break that reads as an item", "- - -|"],
    ["on a marker with no space after it", "-|"],
  ])("leaves Enter alone %s", (_case, text) => {
    expect(run(continueList, text)).toBeNull();
  });

  it("changes nothing in read-only text", () => {
    expect(ran(continueList, "- a|", EditorState.readOnly.of(true))).toEqual({
      text: null,
      transactions: [],
    });
  });

  it("numbers the items after the new one on, with the lists kept numbered", () => {
    expect(run(continueList, "1. a|\n2. b", keepListsNumbered)).toBe("1. a\n2. |\n3. b");
    expect(run(continueList, "1. a|\n\t1. b", keepListsNumbered)).toBe("1. a\n\t1. |\n\t2. b");
  });

  it.each([
    ["- a|", "input"],
    ["> a|", "input"],
    ["> |", "input"],
    ["- |", "delete"],
    ["- a\n\t- |", "delete.dedent"],
  ])("edits %j as the user's %s, scrolled to", (text, event) => {
    const [tr, ...more] = ran(continueList, text).transactions;
    expect(more).toEqual([]);
    expect(tr?.isUserEvent(event)).toBe(true);
    expect(tr?.scrollIntoView).toBe(event !== "delete");
  });
});

// Each case is what Obsidian 1.15.1 gave for it.
describe("continueLine", () => {
  it.each([
    ["indents a bullet's new line to its text", "- a|", "- a\n  |"],
    ["indents a task's to its text, past the box", "- [ ] a|", "- [ ] a\n      |"],
    ["indents a number's by its width", "10. a|", "10. a\n    |"],
    ["keeps a nested item's indent", "- a\n\t- b|", "- a\n\t- b\n\t  |"],
    ["goes on quoting", "> a|", "> a\n> |"],
    ["goes on quoting inside a quoted item", "> - a|", "> - a\n>   |"],
    ["goes on from the start of an item's text", "- |a", "- \n  |a"],
    ["keeps the indent of a quoted line", ">   a|", ">   a\n>   |"],
  ])("%s", (_case, before, after) => {
    expect(run(continueLine, before)).toBe(after);
  });

  it.each([
    ["in a paragraph", "abc|"],
    ["before an item's text", "-| a"],
    ["before a nested item's text", "- a\n\t-| b"],
    ["before a quoted item's text", "> -| a"],
    ["on a line an item goes on to", "- a\n  b|"],
    ["with a selection", "- a«b»c"],
    ["in a code block", "```\n- a|\n```"],
  ])("leaves Shift-Enter alone %s", (_case, text) => {
    expect(run(continueLine, text)).toBeNull();
  });
});

// Each case is what Obsidian 1.15.1 gave for it, with its lists kept numbered.
describe("indentListItems", () => {
  it.each([
    ["nests an item under the one before it", "- a\n- b|", "- a\n\t- b|"],
    ["nests it from a caret before its marker", "- a\n|- b", "- a\n\t|- b"],
    ["nests an empty item", "- a\n- |", "- a\n\t- |"],
    ["leaves a first item, which has none to go under", "- a|", "- a|"],
    ["leaves an item already one level under the one before", "- a\n\t- b|", "- a\n\t- b|"],
    ["moves what is nested in the item with it", "- a\n- b|\n\t- c", "- a\n\t- b|\n\t\t- c"],
    ["nests each item of a selection", "- a\n«- b\n- c»", "- a\n\t«- b\n\t- c»"],
    [
      "moves items selected with their parent once",
      "- a\n«- b\n\t- c\n\t- d»",
      "- a\n\t«- b\n\t\t- c\n\t\t- d»",
    ],
    ["indents after a quote's marker", "> - a\n> - b|", "> - a\n> \t- b|"],
    ["nests a task", "- [ ] a\n- [ ] b|", "- [ ] a\n\t- [ ] b|"],
    ["leaves a blank line inside the item blank", "- a\n- b|\n\n  more", "- a\n\t- b|\n\n\t  more"],
    ["adds its tab before an indent of spaces", "- a\n  - b\n  - c|", "- a\n  - b\n\t  - c|"],
    ["numbers a nested item 1, and the rest on", "1. a\n2. b|\n3. c", "1. a\n\t1. b|\n2. c"],
    ["numbers on in a list the item joins", "1. a\n\t1. x\n2. b|", "1. a\n\t1. x\n\t2. b|"],
    ["numbers each item of a selection", "1. a\n«2. b\n3. c»", "1. a\n\t«1. b\n\t2. c»"],
  ])("%s", (_case, before, after) => {
    expect(run(indentListItems, before, keepListsNumbered)).toBe(after);
  });

  it("numbers a nested item 1 by itself, whatever keeps lists numbered", () => {
    expect(run(indentListItems, "1. a\n2. b|")).toBe("1. a\n\t1. b|");
    expect(run(indentListItems, "1. a\n12. b|")).toBe("1. a\n\t1. b|");
  });

  it("leaves the number of an item that joins a nested list, for the numbering to count on", () => {
    expect(run(indentListItems, "1. a\n\t1. x\n5. b|")).toBe("1. a\n\t1. x\n\t5. b|");
    // Under a bullet list it starts a list of its own.
    expect(run(indentListItems, "1. a\n\t- x\n5. b|")).toBe("1. a\n\t- x\n\t1. b|");
  });

  it("is the user's indent, with nothing dispatched where nothing moves", () => {
    const [tr] = ran(indentListItems, "- a\n- b|").transactions;
    expect(tr?.isUserEvent("input.indent")).toBe(true);
    expect(tr?.scrollIntoView).toBe(true);
    expect(ran(indentListItems, "- a|").transactions).toEqual([]);
  });

  it.each([
    ["in a paragraph", "abc|"],
    ["on a line an item goes on to", "- a\n  b|"],
    ["in read-only text", "- a\n- b|"],
  ])("leaves Tab alone %s", (name, text) => {
    const readOnly = EditorState.readOnly.of(name === "in read-only text");
    expect(run(indentListItems, text, readOnly)).toBeNull();
  });
});

describe("outdentListItems", () => {
  it.each([
    [
      "moves a nested item out, with what is nested in it",
      "- a\n\t- b|\n\t\t- c",
      "- a\n- b|\n\t- c",
    ],
    ["leaves an item of the outermost list", "- a|", "- a|"],
    ["takes an indent of spaces off", "- a\n  - b|", "- a\n- b|"],
    ["takes four spaces off", "- a\n    - b|", "- a\n- b|"],
    ["takes the indent after a quote's marker", "> - a\n> \t- b|", "> - a\n> - b|"],
    [
      "numbers the item on in its new list, and those after it from 1",
      "1. a\n\t1. b|\n\t2. c\n2. d",
      "1. a\n2. b|\n\t1. c\n3. d",
    ],
    [
      "keeps the numbers of a list already nested in the item",
      "1. a\n\t1. b|\n\t\t5. x\n\t2. c",
      "1. a\n2. b|\n\t5. x\n\t6. c",
    ],
    ["moves each item of a selection", "- a\n\t«- b\n\t- c»", "- a\n«- b\n- c»"],
    ["numbers each item of a selection on", "1. a\n\t«1. b\n\t2. c»", "1. a\n«2. b\n3. c»"],
  ])("%s", (_case, before, after) => {
    expect(run(outdentListItems, before, keepListsNumbered)).toBe(after);
  });

  it.each([
    ["an item of the outermost list, and the one after it", "1. a|\n5. b", "1. a|\n5. b"],
    [
      "the items after one that has a list of its own",
      "1. a\n\t1. b|\n\t\t5. x\n\t2. c",
      "1. a\n1. b|\n\t5. x\n\t2. c",
    ],
    ["the item after one moved with it", "1. a\n\t«1. b\n\t2. c»", "1. a\n«1. b\n2. c»"],
  ])("by itself, leaves the number of %s", (_case, before, after) => {
    expect(run(outdentListItems, before)).toBe(after);
  });

  it("numbers the items left nested in a moved item on from 1", () => {
    expect(run(outdentListItems, "1. a\n\t1. b|\n\t2. c\n\t3. d", keepListsNumbered)).toBe(
      "1. a\n2. b|\n\t1. c\n\t2. d",
    );
  });

  it("is the user's dedent", () => {
    const [tr] = ran(outdentListItems, "- a\n\t- b|").transactions;
    expect(tr?.isUserEvent("delete.dedent")).toBe(true);
  });

  it("leaves Shift-Tab alone in a paragraph", () => {
    expect(run(outdentListItems, "\tabc|")).toBeNull();
  });
});

/** The text after typing `insert` at the caret of `text`, as the user's `event`. */
function type(text: string, insert: string, event: string | null = "input.type") {
  const state = stateOf(text, keepListsNumbered);
  const { from, to } = state.selection.main;
  return marked(
    state.update({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: event ?? undefined,
    }).state,
  );
}

// Each case is what Obsidian 1.15.1 gave for it, but code blocks, which 1.16 leaves alone.
describe("keepListsNumbered", () => {
  it.each([
    ["numbers a list on from its first item", "1. a\n1. b|\n1. c", "1. a\n2. bX|\n3. c"],
    ["keeps the first item's number, whatever it is", "3. a|\n7. b\n9. c", "3. aX|\n4. b\n5. c"],
    ["numbers on from 0", "0. a|\n5. b", "0. aX|\n1. b"],
    ["numbers across a blank line", "1. a|\n\n5. b", "1. aX|\n\n2. b"],
    ["numbers across a line the item goes on to", "1. a|\n   more\n5. b", "1. aX|\n   more\n2. b"],
    ["keeps a list's delimiter", "1) a|\n5) b", "1) aX|\n2) b"],
    // Markdown starts another list where the delimiter changes; Obsidian numbers on.
    ["leaves a list of another delimiter", "1. a|\n5) b", "1. aX|\n5) b"],
    ["numbers tasks", "1. [ ] a|\n5. [ ] b", "1. [ ] aX|\n2. [ ] b"],
    ["numbers a quoted list", "> 1. a|\n> 5. b", "> 1. aX|\n> 2. b"],
    [
      "leaves the list a nested one is in",
      "1. a\n\t5. b|\n\t9. c\n4. d",
      "1. a\n\t5. bX|\n\t6. c\n4. d",
    ],
    [
      "leaves a nested list under another item",
      "1. a\n\t1. b\n5. c\n\t3. d|\n\t3. e",
      "1. a\n\t1. b\n5. c\n\t3. dX|\n\t4. e",
    ],
    ["leaves a list past a bullet", "1. a|\n- x\n5. b", "1. aX|\n- x\n5. b"],
    ["leaves a list the edit is outside", "x|\n\n1. a\n5. b", "xX|\n\n1. a\n5. b"],
    [
      "leaves another list",
      "1. a\n5. b\n\ntext\n\n3. c|\n9. d",
      "1. a\n5. b\n\ntext\n\n3. cX|\n4. d",
    ],
    ["leaves numbers in a code block", "```\n1. a|\n5. b\n```", "```\n1. aX|\n5. b\n```"],
  ])("%s", (_case, before, after) => {
    expect(type(before, "X")).toBe(after);
  });

  it("numbers an item typed after a list", () => {
    expect(type("1. a\n|", "7. b")).toBe("1. a\n2. b|");
  });

  it("numbers the items after a deleted one", () => {
    expect(type("1. a\n«2. b\n»3. c", "", "delete.selection")).toBe("1. a\n|2. c");
  });

  it("numbers the list a joined line's item was in", () => {
    expect(type("1. a«\n»2. b\n3. c", "", "delete.backward")).toBe("1. a|2. b\n2. c");
  });

  it("numbers each list of the items pasted", () => {
    expect(type("1. a|", "\n\t5. p\n\t9. q\n9. z", "input.paste")).toBe(
      "1. a\n\t5. p\n\t6. q\n2. z|",
    );
  });

  it("writes nothing where the numbers already count on", () => {
    const state = stateOf("1. a|\n2. b", keepListsNumbered);
    const spec = { changes: { from: 4, insert: "X" }, userEvent: "input.type" };
    expect(state.update(spec).changes.toJSON()).toEqual(
      stateOf("1. a|\n2. b").update(spec).changes.toJSON(),
    );
  });

  it("numbers items moved into a list", () => {
    expect(type("1. a\n|", "9. x\n9. y", "move.drop")).toBe("1. a\n2. x\n3. y|");
  });

  it.each([
    ["another device's edit or an undo, which name no user event", null],
    ["an IME's composition, which a change beside it would break", "input.type.compose"],
    ["a selection alone", "select"],
  ])("leaves the numbers during %s", (_case, event) => {
    expect(type("1. a|\n5. b", "X", event)).toBe("1. aX|\n5. b");
  });

  it("numbers a list the toolbar makes, on from the list before it", () => {
    const made = run(FORMAT_COMMANDS.orderedList, "1. a\n2. b\nc|", keepListsNumbered);
    expect(made).toBe("1. a\n2. b\n3. c|");
  });
});

describe("markdownKeys", () => {
  /** An editor's text after `key`, pressed in it, and the user events of what it dispatched. */
  const pressed = async (key: string, shiftKey: boolean, text: string) => {
    const { EditorView } = await import("@codemirror/view");
    const events: (string | undefined)[] = [];
    const scrolled: boolean[] = [];
    const seen = EditorView.updateListener.of((update) => {
      for (const tr of update.transactions) {
        events.push(tr.annotation(Transaction.userEvent));
        scrolled.push(tr.scrollIntoView);
      }
    });
    const view = new EditorView({
      state: stateOf(text, [markdownKeys, seen]),
      parent: document.body,
    });
    const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(event);
    const after = marked(view.state);
    view.destroy();
    return { after, handled: event.defaultPrevented, events, scrolled };
  };

  it.each([
    ["Enter starts the next item, numbered on", "Enter", false, "1. a|\n2. b", "1. a\n2. |\n3. b"],
    ["Shift-Enter goes on with the item", "Enter", true, "- a|", "- a\n  |"],
    ["Tab nests an item", "Tab", false, "- a\n- b|", "- a\n\t- b|"],
    ["Shift-Tab moves it out", "Tab", true, "- a\n\t- b|", "- a\n- b|"],
    ["Tab indents a line of code", "Tab", false, "```\na|\n```", "```\n\ta|\n```"],
    [
      "Tab indents each line of code selected",
      "Tab",
      false,
      "```\n«a\nb»\n```",
      "```\n\t«a\n\tb»\n```",
    ],
    ["Shift-Tab takes a tab off a line of code", "Tab", true, "```\n\ta|\n```", "```\na|\n```"],
    ["Shift-Tab takes the indent off indented code", "Tab", true, "\tab|c", "ab|c"],
    [
      "Shift-Tab takes spaces off a line of code",
      "Tab",
      true,
      "```\n      a|\n```",
      "```\n  a|\n```",
    ],
    ["Shift-Tab leaves code with no indent", "Tab", true, "```\na|\n```", "```\na|\n```"],
  ])("%s", async (_case, key, shift, before, after) => {
    expect(await pressed(key, shift, before)).toMatchObject({ after, handled: true });
  });

  // Obsidian indents the line; on a page, Tab outside lists and code moves focus.
  it.each([
    ["Tab in a paragraph", "Tab", false, "ab|c"],
    ["Shift-Tab in a paragraph", "Tab", true, "ab|c"],
    ["Tab on lines only partly code", "Tab", false, "«a\n```\nb»\n```"],
  ])("leaves %s to the page", async (_case, key, shift, text) => {
    expect(await pressed(key, shift, text)).toEqual({
      after: text,
      handled: false,
      events: [],
      scrolled: [],
    });
  });

  it("indents code as the user's edit, scrolled to", async () => {
    expect(await pressed("Tab", false, "```\na|\n```")).toMatchObject({
      events: ["input.indent"],
      scrolled: [true],
    });
    expect(await pressed("Tab", true, "```\n\ta|\n```")).toMatchObject({
      events: ["delete.dedent"],
      scrolled: [true],
    });
  });

  it("leaves Tab alone in read-only code", async () => {
    const { EditorView } = await import("@codemirror/view");
    const state = stateOf("```\na|\n```", [markdownKeys, EditorState.readOnly.of(true)]);
    const view = new EditorView({ state, parent: document.body });
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(event);
    view.destroy();
    expect(event.defaultPrevented).toBe(false);
  });

  it("leaves Backspace after a marker to delete one character, as Obsidian does", async () => {
    expect(await pressed("Backspace", false, "- |a")).toMatchObject({
      after: "- |a",
      handled: false,
    });
  });
});

describe("lineShiftsAt", () => {
  it.each([
    ["neither in a paragraph", "ab|c", false, false],
    [
      "neither on a list's first item, with none to nest under and no level to leave",
      "- a|",
      false,
      false,
    ],
    ["indenting an item that has one before it", "- a\n- b|", true, false],
    ["unindenting a nested item, the first of its list", "- a\n\t- b|", false, true],
    ["both on a nested item that has one before it", "- a\n\t- b\n\t- c|", true, true],
    ["indenting code with no indent to take off", "```\nco|de\n```", true, false],
    ["both on indented code", "```\n\tco|de\n```", true, true],
    [
      "neither when one of the lines selected is outside the code",
      "a«b\n```\ncode»\n```",
      false,
      false,
    ],
    ["either where any selection's item can move", "- a|\n- b|", true, false],
  ])("offers %s", (_case, text, canIndent, canOutdent) => {
    expect(lineShiftsAt(stateOf(text))).toEqual({ canIndent, canOutdent });
  });

  it("offers neither in read-only text", () => {
    const state = stateOf("- a\n\t- b\n\t- c|", EditorState.readOnly.of(true));
    expect(lineShiftsAt(state)).toEqual({ canIndent: false, canOutdent: false });
  });

  it("changes nothing by asking", () => {
    const state = stateOf("- a\n- b|");
    lineShiftsAt(state);
    expect(marked(state)).toBe("- a\n- b|");
  });
});
