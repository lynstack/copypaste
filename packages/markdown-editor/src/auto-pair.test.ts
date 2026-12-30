import { EditorState, StateEffect, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { autoPair, deletePair, typedPair } from "./auto-pair.ts";
import { keepListsNumbered } from "./list-numbers.ts";
import { marked, ran, run, stateOf } from "../test/commands.ts";
import { editorOf } from "../test/editor.ts";

/** A key that moves the caret, with the offset from the selection's head it moves it by. */
const MOVES: Readonly<Record<string, number>> = { Left: -1, Right: 1, Collapse: 0 };

/**
 * `text` (`stateOf`) after typing `keys`, as `marked`: each a character, inserted where
 * `typedPair` passes it; one of `MOVES`, which moves the caret; or `⏎`, a new line.
 */
function typing(text: string, keys: string[], extensions: Extension = []) {
  let state = stateOf(text, [autoPair, extensions]);
  for (const key of keys) {
    const move = MOVES[key];
    const { head } = state.selection.main;
    if (move !== undefined) state = state.update({ selection: { anchor: head + move } }).state;
    else {
      const char = key === "⏎" ? "\n" : key;
      const tr = typedPair(state, char) ?? state.update(state.replaceSelection(char));
      state = tr.state;
    }
  }
  return marked(state);
}

/** What `typedPair` does with `char`, which it must not pass. */
const paired = (state: EditorState, char: string) => defined(typedPair(state, char) ?? undefined);

// Each case is what Obsidian 1.15.1 gave for it.
describe("typedPair", () => {
  it.each([
    // Brackets.
    ["closes a parenthesis", "|", "(", "(|)"],
    ["closes a square bracket", "|", "[", "[|]"],
    ["closes a brace", "|", "{", "{|}"],
    ["closes two brackets typed one after the other", "|", "[[", "[[|]]"],
    ["closes a bracket before a space", "|\tx", "(", "(|)\tx"],
    ["closes one before a closing parenthesis", "(|)", "(", "((|))"],
    ["closes one before a closing square bracket", "[|]", "(", "[(|)]"],
    ["closes one before a closing brace", "{|}", "(", "{(|)}"],
    ["closes one before a colon", "|:", "(", "(|):"],
    ["closes one before a semicolon", "|;", "(", "(|);"],
    ["closes one before a greater-than sign", "<|>", "(", "<(|)>"],
    ["closes one before a double quote", '"|"', "{", '"{|}"'],
    ["closes one before a single quote", "'|'", "(", "'(|)'"],
    ["closes one in a quote", "> |", "(", "> (|)"],
    ["closes one in a code block", "```\n|\n```", "(", "```\n(|)\n```"],
    ["leaves a bracket open before a word", "|abc", "(", "(|abc"],
    ["leaves one open before a period", "|.", "(", "(|."],
    ["leaves one open before a comma", "|,", "(", "(|,"],
    ["leaves one open before a star", "**|**", "[", "**[|**"],
    ["leaves one open before a backtick", "`|`", "(", "`(|`"],
    ["leaves one open before an underscore", "_|_", "(", "_(|_"],
    ["leaves one open before a tilde", "~|~", "(", "~(|~"],
    ["leaves one open before an equals sign", "=|=", "(", "=(|="],
    ["doesn't close a less-than sign", "|", "<", "<|"],
    // Quotes and Markdown's marks.
    ["closes a double quote", "|", '"', '"|"'],
    ["closes a single quote", "|", "'", "'|'"],
    ["closes a star", "|", "*", "*|*"],
    ["closes an underscore", "|", "_", "_|_"],
    ["closes a backtick", "|", "`", "`|`"],
    ["closes a mark after a space", "abc |", "*", "abc *|*"],
    ["closes one before a space", "|\tx", "*", "*|*\tx"],
    ["closes one in a heading", "# |", "*", "# *|*"],
    ["closes one in a list item", "- |", "*", "- *|*"],
    ["closes one in inline code", "`a | b`", "*", "`a *|* b`"],
    ["closes one in a code block", "```js\n|\n```", "*", "```js\n*|*\n```"],
    ["closes a backtick in a code block", "```\n|\n```", "`", "```\n`|`\n```"],
    ["leaves a star open after a word", "abc|", "*", "abc*|"],
    ["leaves an underscore open in a word", "snake|", "_", "snake_|"],
    ["leaves a double quote open after a word", "abc|", '"', 'abc"|'],
    ["leaves an apostrophe alone", "don|", "'", "don'|"],
    ["leaves a backtick open after a word", "abc|", "`", "abc`|"],
    ["leaves a star open before a word", "|abc", "*", "*|abc"],
    ["leaves one open before a period", "|.", "*", "*|."],
    ["leaves one open before a colon", "|:", "*", "*|:"],
    ["leaves one open before a closing bracket", "[|]", "*", "[*|]"],
    ["leaves one open before a quote", '"|"', "*", '"*|"'],
    ["leaves a double quote open before a parenthesis", "(|)", '"', '("|)'],
    ["leaves a double quote open before a star", "*|*", '"', '*"|*'],
    ["leaves a backtick open before a period", "|.", "`", "`|."],
    ["types a star before one already there", "|*", "*", "*|*"],
    ["leaves a second star open, as bold's marks", "**a|", "**", "**a**|"],
    ["doesn't close a tilde", "|", "~", "~|"],
    ["doesn't close an equals sign", "|", "=", "=|"],
    ["doesn't close a dollar sign", "|", "$", "$|"],
    ["leaves three double quotes as typed", "|", '"""', '"""|'],
    ["leaves the star of a list's marker closed", "|", "* a", "* a|*"],
    // Stepping over.
    ["steps over the parenthesis it closed with", "|", "()", "()|"],
    ["steps over the star it closed with", "|", "*a*", "*a*|"],
    ["steps over a star, to type bold's marks", "say |", "**", "say **|"],
    ["types bold as it reads", "|", "**a**", "**a**|"],
    ["types strikethrough as it reads", "|", "~~a~~", "~~a~~|"],
    ["closes a bracket in a mark it closed, not the mark in it", "|", '"(', '"(|)"'],
    ["leaves a mark in a bracket it closed open", "|", "(*", "(*|)"],
    ["leaves a bracket in a mark it closed open", "|", "*(", "*(|*"],
    ["types a parenthesis before one that was there", "(|)", ")", "()|)"],
    ["types a star before one that was there", "*abc|*", "*", "*abc*|*"],
    ["types a backtick before one that was there", "`abc|`", "`", "`abc`|`"],
    ["types a quote before one that was there", '"abc|"', '"', '"abc"|"'],
    ["steps over after the caret moved on the line", "|", ["(", "a", "Left", "Right", ")"], "(a)|"],
    [
      "types a parenthesis after the caret left the line and came back",
      "x\n|",
      ["(", "Left", "Left", "Right", "Right", ")"],
      "x\n()|)",
    ],
    [
      "types a parenthesis after the caret went to the next line and came back",
      "|\nx",
      ["(", "Right", "Right", "Left", "Left", ")"],
      "()|)\nx",
    ],
    [
      "types one before another's, after the one it closed with",
      "|)",
      ["(", "Right", ")"],
      "())|)",
    ],
    ["steps over what it wrapped a selection with", "a «b» c", ["(", "Collapse", ")"], "a (b)| c"],
    ["steps over it at a line's start", "«a\n»b", ["(", "Collapse", ")"], "(a\n)|b"],
    // Fences.
    ["closes a fence at the third backtick", "|", "```", "```|\n```"],
    ["leaves the caret where the language goes", "|", "```js⏎x", "```js\nx|\n```"],
    ["closes a fence on two backticks that were there", "``|", "`", "```|\n```"],
    ["closes one in the middle of a line", "ab |cd", "```", "ab ```|\n```cd"],
    ["closes one after a word", "ab|", "```", "ab```|\n```"],
    ["closes one above other text", "|\ncd", "```", "```|\n```\ncd"],
    ["closes one in a list item, indented to its text", "- |", "```", "- ```|\n  ```"],
    ["closes one in a quote, quoted", "> |", "```", "> ```|\n> ```"],
    ["closes one with the line's indent", "  |", "```", "  ```|\n  ```"],
    [
      "closes one typed to close a block, as a block of its own",
      "```js\ncode\n|",
      "```",
      "```js\ncode\n```|\n```",
    ],
    ["closes one in a code block", "```\n|\n```", "```", "```\n```|\n```\n```"],
    ["types a fourth backtick alone", "|", "````", "````|\n```"],
    ["types a third backtick before two others", "``|``", "`", "```|``"],
    ["leaves three tildes as typed", "|", "~~~", "~~~|"],
    // Selections.
    ["wraps a selection in parentheses", "say «hello» now", "(", "say («hello») now"],
    ["wraps one in square brackets", "say «hello» now", "[", "say [«hello»] now"],
    ["wraps one in braces", "say «hello» now", "{", "say {«hello»} now"],
    ["wraps one in double quotes", "say «hello» now", '"', 'say "«hello»" now'],
    ["wraps one in single quotes", "say «hello» now", "'", "say '«hello»' now"],
    ["wraps one in stars", "say «hello» now", "*", "say *«hello»* now"],
    ["wraps one in underscores", "say «hello» now", "_", "say _«hello»_ now"],
    ["wraps one in backticks", "say «hello» now", "`", "say `«hello»` now"],
    ["wraps one in tildes", "say «hello» now", "~", "say ~«hello»~ now"],
    ["wraps one in equals signs", "say «hello» now", "=", "say =«hello»= now"],
    ["wraps one inside a word", "a«b»c", "*", "a*«b»*c"],
    ["wraps each of several selections", "«a» «b»", "(", "(«a») («b»)"],
    ["replaces a selection with a less-than sign", "say «hello» now", "<", "say <| now"],
    ["closes a bracket at each of several carets", "|\n|", "(", "(|)\n(|)"],
    ["types a star at each caret when one of them can't close it", "| a|", "*", "*| a*|"],
  ])("%s", (_case, before, keys, after) => {
    expect(typing(before, [...keys])).toBe(after);
  });

  it.each([
    ["a character that pairs with nothing", "|", "a"],
    ["a bracket before a word", "|abc", "("],
    ["a mark after a word", "abc|", "*"],
    ["a mark that only wraps, at a caret", "|", "~"],
    ["a closing bracket it didn't type", "(|)", ")"],
  ])("passes %s, to be inserted as typed", (_case, text, char) => {
    expect(typedPair(stateOf(text, autoPair), char)).toBeNull();
  });

  it("makes a fence of backticks alone", () => {
    expect(typing("``|", ["*"])).toBe("``*|*");
  });

  it("steps over a closing character the list's numbering moved", () => {
    expect(typing("9. a\n9. |", ["(", ")"], keepListsNumbered)).toBe("9. a\n10. ()|");
  });

  it("takes no other effect for a closing character typed", () => {
    const other = StateEffect.define<number>();
    const { state } = stateOf("(|)", autoPair).update({ effects: other.of(1) });
    expect(typedPair(state, ")")).toBeNull();
  });

  it("steps over a closing character without writing it again", () => {
    const opened = paired(stateOf("|", autoPair), "*").state;
    const stepped = paired(opened, "*");
    expect(stepped.docChanged).toBe(false);
    expect(marked(stepped.state)).toBe("**|");
  });

  // As measured in Obsidian 1.16.2: a script with no spaces between words reads as one.
  it.each([
    ["closes a bracket before such text", "我买了|手机", "(", "我买了(|)手机"],
    ["closes a star after it and before it", "我买了|手机", "*", "我买了*|*手机"],
    ["closes a quote in it", "我买了|手机", '"', '我买了"|"手机'],
    ["closes an underscore at its end", "日本|", "_", "日本_|_"],
    ["closes an apostrophe at its end", "日本|", "'", "日本'|'"],
    ["closes a star before its punctuation", "你好|，再见", "*", "你好*|*，再见"],
    ["closes a star after its punctuation", "你好。|", "*", "你好。*|*"],
    ["closes a star in Thai", "ไทย|ภาษา", "*", "ไทย*|*ภาษา"],
    ["closes a bracket between a word and it", "abc|日本", "(", "abc(|)日本"],
    ["leaves a star after a word alone", "abc|日本", "*", "abc*|日本"],
    ["leaves a bracket before a word alone", "日本|abc", "(", "日本(|abc"],
    ["leaves a bracket in Korean, which has spaces", "한국|어", "(", "한국(|어"],
    ["leaves a star after Korean", "한국|", "*", "한국*|"],
  ])("%s", (_case, before, char, after) => {
    expect(typing(before, [char])).toBe(after);
  });

  it("types as the user does, the caret kept in view", () => {
    const tr = paired(stateOf("|", autoPair), "(");
    expect(tr.isUserEvent("input.type")).toBe(true);
    expect(tr.scrollIntoView).toBe(true);
  });
});

// Each case is what Obsidian 1.15.1 gave for it.
describe("deletePair", () => {
  it.each([
    ["parentheses", "(|)", "|"],
    ["square brackets", "[|]", "|"],
    ["braces", "{|}", "|"],
    ["double quotes", '"|"', "|"],
    ["single quotes", "'|'", "|"],
    ["stars", "*|*", "|"],
    ["underscores", "_|_", "|"],
    ["backticks", "`|`", "|"],
    ["the inner stars of an empty bold", "**|**", "*|*"],
    ["a pair in a code block", "```\n*|*\n```", "```\n|\n```"],
    ["a pair at each caret", "(|) [|]", "| |"],
  ])("deletes both of %s", (_case, before, after) => {
    expect(run(deletePair, before)).toBe(after);
  });

  it.each([
    ["between tildes", "~|~"],
    ["between equals signs", "=|="],
    ["between angle brackets", "<|>"],
    ["after a bracket nothing closes", "(|"],
    ["between a bracket and another's closing one", "(|]"],
    ["at the text's start", "|)"],
    ["with a selection", "(«a»)"],
    ["when one of several carets is in no pair", "(|) a|"],
  ])("leaves Backspace alone %s", (_case, text) => {
    expect(run(deletePair, text)).toBeNull();
  });

  it("deletes backward as the user does, the caret kept in view", () => {
    const [tr] = ran(deletePair, "(|)").transactions;
    expect(defined(tr).isUserEvent("delete.backward")).toBe(true);
    expect(defined(tr).scrollIntoView).toBe(true);
  });

  it("changes nothing in read-only text", () => {
    expect(ran(deletePair, "(|)", EditorState.readOnly.of(true))).toEqual({
      text: null,
      transactions: [],
    });
  });
});

describe("the Markdown keys", () => {
  /** Hands `insert` to the editor's input handlers for `[from, to]`, as CodeMirror does. */
  const input = (view: EditorView, insert: string, from: number, to = from) =>
    view.state
      .facet(EditorView.inputHandler)
      .some((handler) => handler(view, from, to, insert, () => view.state.update({})));

  it("close what is typed at the caret", () => {
    const editor = editorOf("");
    expect(input(editor.view, "(", 0)).toBe(true);
    expect(editor.text()).toBe("()");
    expect(editor.caret()).toBe(1);
  });

  it("delete a pair with one Backspace", () => {
    const editor = editorOf("()");
    editor.caretAt(1);
    editor.press("Backspace");
    expect(editor.text()).toBe("");
  });

  it.each([
    ["what is typed before the selection's start", "ab", 1, 2, "(", 0, 2],
    ["what is typed past the selection's end", "ab", 0, 1, "(", 0, 2],
    ["more than a character, as a paste is", "", 0, 0, "((", 0, 0],
    ["a character that pairs with nothing", "", 0, 0, "a", 0, 0],
  ])("pass %s", (_case, text, anchor, head, insert, from, to) => {
    const editor = editorOf(text);
    editor.view.dispatch({ selection: { anchor, head } });
    expect(input(editor.view, insert, from, to)).toBe(false);
    expect(editor.text()).toBe(text);
  });

  it("pass what is typed into read-only text", () => {
    const editor = editorOf("", { readOnly: true });
    expect(input(editor.view, "(", 0)).toBe(false);
    expect(editor.text()).toBe("");
  });

  const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36";

  it.each([
    ["pass what an IME started composing", "desktop", { started: true, changed: false }, false],
    ["pass what an IME is composing on Android", ANDROID, { started: true, changed: true }, false],
    // Android holds a composition open on the word at the caret while nothing is composed.
    ["close what is typed on Android", ANDROID, { started: true, changed: false }, true],
  ])("%s", (_case, userAgent, { started, changed }, closes) => {
    const editor = editorOf("");
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    vi.spyOn(editor.view, "compositionStarted", "get").mockReturnValue(started);
    vi.spyOn(editor.view, "composing", "get").mockReturnValue(changed);
    expect(input(editor.view, "(", 0)).toBe(closes);
    expect(editor.text()).toBe(closes ? "()" : "");
  });
});
