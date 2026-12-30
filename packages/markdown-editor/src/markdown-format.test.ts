import { EditorState, type Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { setHeading } from "./line-formats.ts";
import {
  FORMAT_COMMANDS,
  FORMAT_KEY_COMMANDS,
  FORMATS,
  formatsAt,
  headingAt,
  NO_FORMATS,
  formatStateAt,
  type Format,
} from "./markdown-format.ts";
import { ran, run, stateOf } from "../test/commands.ts";

/** The text after `format` (`run`). */
const apply = (format: Format, text: string) => run(FORMAT_COMMANDS[format], text);

describe("every format", () => {
  it.each(FORMATS)("%s changes nothing in read-only text", (format) => {
    const readOnly = EditorState.readOnly.of(true);
    expect(ran(FORMAT_COMMANDS[format], "say «hi»", readOnly)).toEqual({
      text: null,
      transactions: [],
    });
  });

  it.each(FORMATS)("%s scrolls to the selection, as an edit of the user's", (format) => {
    const [tr, ...more] = ran(FORMAT_COMMANDS[format], "say «hi»").transactions;
    expect(more).toEqual([]);
    expect(tr?.scrollIntoView).toBe(true);
    expect(tr?.isUserEvent("input")).toBe(true);
  });
});

// Each case is what Obsidian 1.15.1 gave for it, but those marked "ours".
describe("inline formats", () => {
  it.each([
    ["bold", "say «hi» now", "say **«hi»** now"],
    ["italic", "say «hi» now", "say *«hi»* now"],
    ["strike", "say «hi» now", "say ~~«hi»~~ now"],
    ["code", "say «hi» now", "say `«hi»` now"],
  ] as const)("wraps the selection in %s's markup", (format, before, after) => {
    expect(apply(format, before)).toBe(after);
  });

  it.each([
    ["bold", "say **h|i** now", "say h|i now"],
    ["bold", "say __h|i__ now", "say h|i now"],
    ["italic", "say *«hi»* now", "say «hi» now"],
    ["italic", "say _h|i_ now", "say h|i now"],
    ["strike", "say ~~h|i~~ now", "say h|i now"],
    ["code", "say `h|i` now", "say h|i now"],
  ] as const)("removes %s's markup, as typed, around the selection", (format, before, after) => {
    expect(apply(format, before)).toBe(after);
  });

  // [case, text before, text after], with Bold; the other inline formats follow the same rules.
  it.each([
    // A caret outside a span.
    [
      "wraps the word at a caret, keeping the caret in it",
      "say hel|lo world",
      "say **hel|lo** world",
    ],
    ["wraps the word from its first letter", "say |hello world", "say **|hello** world"],
    ["wraps the word from its end, the caret past it", "say hello| world", "say **hello**| world"],
    ["ends a word at a hyphen", "foo-b|ar baz", "foo-**b|ar** baz"],
    ["ends a word at an apostrophe", "do|n't go", "**do|n**'t go"],
    ["finds the word at a caret on any line", "first\nsay h|i", "first\nsay **h|i**"],
    ["opens an empty pair away from a word", "say | now", "say **|** now"],
    ["opens an empty pair before punctuation", "hi |, there", "hi **|**, there"],
    ["opens an empty pair in empty text", "|", "**|**"],
    ["wraps a word in a span of another format", "*he|llo* x", "***he|llo*** x"],
    ["wraps a word in inline code", "`hel|lo` x", "`**hel|lo**` x"],
    ["wraps a word in a code block", "```\nhel|lo\n```", "```\n**hel|lo**\n```"],
    // A caret in a span.
    ["removes the whole span a caret is in", "**hello wor|ld** x", "hello wor|ld x"],
    ["removes the span from between its opening marks", "*|*hello** x", "|hello x"],
    // As in 1.16.2, whose button removes the span where its shortcut steps out.
    ["removes the span from its text's end", "**hello|** x", "hello| x"],
    ["removes one format of two around a caret", "***he|llo*** x", "*he|llo* x"],
    // Ours: Obsidian writes a second pair into the marks there, or does nothing.
    ["removes the span a caret is just before", "|**hello** x", "|hello x"],
    ["removes the span a caret is just after", "**hello**| x", "hello| x"],
    ["removes the span from its text's start", "**|hello** x", "|hello x"],
    ["removes an empty pair pressed again", "a **|** b", "a | b"],
    ["leaves a longer run of marks, and adds a pair", "a ***|*** b", "a *****|***** b"],
    ["reads more marks before the caret as no pair", "a ***|** b", "a *****|**** b"],
    ["reads more marks after the caret as no pair", "a **|*** b", "a ****|***** b"],
    ["reads marks before the caret alone as no pair", "a **| b", "a ****|** b"],
    ["reads marks after the caret alone as no pair", "a |** b", "a **|**** b"],
    // A selection.
    ["leaves a space at a selection's end outside", "say «hello »world", "say **«hello»** world"],
    ["leaves a space at a selection's start outside", "say« hello» world", "say **«hello»** world"],
    ["changes nothing for a selection of spaces", "a«  »b", "a«  »b"],
    ["removes the span around a selection that is all of it", "say «**hi**» now", "say «hi» now"],
    ["removes the whole span around part of its text", "**he«ll»o** x", "he«ll»o x"],
    ["removes the whole span around one of its words", "**one «two» three**", "one «two» three"],
    ["bolds a selection partly bold, in one span", "«a **b** c»", "**«a b c»**"],
    ["joins two spans a selection covers", "«**a** and **b**»", "**«a and b»**"],
    ["puts its own marks in place of a span's", "«__a__ b»", "**«a b»**"],
    ["reaches to the start of a span the selection ends in", "«one **tw»o**", "**«one tw»o**"],
    [
      "reaches to the end of a span the selection starts in",
      "**he«llo** world»",
      "**he«llo world»**",
    ],
    // Lines.
    ["wraps each line, after its list marker", "- «one\n- two»", "- **«one**\n- **two»**"],
    ["wraps a heading's text", "«# Title»", "# **«Title»**"],
    ["wraps each quoted line's text", "«> one\n> two»", "> **«one**\n> **two»**"],
    ["wraps a task's text", "«- [ ] one»", "- [ ] **«one»**"],
    ["wraps an indented item's text", "«\t- one»", "\t- **«one»**"],
    ["bolds the lines not bold, where some are", "**«one**\ntwo»", "**«one**\n**two»**"],
    ["skips a blank line", "«one\n\ntwo»", "**«one**\n\n**two»**"],
    ["wraps a selection in a code block", "```\n«hello»\n```", "```\n**«hello»**\n```"],
    // Several ranges.
    ["wraps each caret's word", "o|ne t|wo", "**o|ne** **t|wo**"],
    ["removes the spans every range is in", "**o|ne** **«two»**", "o|ne «two»"],
    ["bolds the ranges not bold, where some are", "**«one»** «two»", "**«one»** **«two»**"],
    ["wraps a word two carets share once", "h|e|llo", "**h|e|llo**"],
    ["wraps a caret's word and a selection in it once", "«a b»c|", "**«a b»c**|"],
    ["wraps once a word a selection and then a caret are in", "a b«c»d|e", "a **b«c»d|e**"],
    ["wraps selections that touch once", "«ab»«cd»", "**«ab»«cd»**"],
    ["leaves a span a caret is in, where another is in none", "__o|ne__ t|wo", "__o|ne__ **t|wo**"],
    ["leaves a span a selection is in, as typed", "«__one__» «two»", "«__one__» **«two»**"],
  ])("%s", (_case, before, after) => {
    expect(apply("bold", before)).toBe(after);
  });

  // As measured in Obsidian 1.16.2: a word is told by its spaces, or by another script around it.
  it.each([
    [
      "wraps a word of another script inside text with no spaces",
      "我买了iPho|ne15手机",
      "我买了**iPho|ne15**手机",
    ],
    ["wraps a number inside such text", "日2|0年", "日**2|0**年"],
    ["is on no word in such text", "我买|了手机", "我买**|**了手机"],
    ["is on no word before such text", "x |日本", "x **|**日本"],
    ["is on no word at the start of a word in it", "我买了|iPhone", "我买了**|**iPhone"],
    ["is on no word at the end of a word in it", "买iPhone|手机", "买iPhone**|**手机"],
    ["is on no word at the end of a word after it", "日本abc| x", "日本abc**|** x"],
    ["is on no word in Thai", "ไทย|ภาษา", "ไทย**|**ภาษา"],
    ["wraps a Korean word, which spaces end", "한국|어 x", "**한국|어** x"],
    ["wraps a Vietnamese word", "xin ch|ào bạn", "xin **ch|ào** bạn"],
    ["wraps a selection of such text", "«日本»語", "**«日本»**語"],
  ])("%s", (_case, before, after) => {
    expect(apply("bold", before)).toBe(after);
  });

  it.each([
    ["bold", "**hello|** x", "**hello**| x"],
    ["italic", "*hello|* x", "*hello*| x"],
    ["strike", "~~hello|~~ x", "~~hello~~| x"],
    ["code", "`hello|` x", "`hello`| x"],
    ["bold", "***hello|*** x", "***hello**|* x"],
    ["bold", "**hel|lo** x", "hel|lo x"],
    ["bold", "a **|** b", "a | b"],
    ["bold", "hel|lo x", "**hel|lo** x"],
    ["quote", "x|", "> x|"],
  ] as const)("the shortcut of %s makes %j %j", (format, before, after) => {
    expect(run(FORMAT_KEY_COMMANDS[format], before)).toBe(after);
  });

  it("removes bold from inside italic", () => {
    expect(apply("italic", "***he|llo*** x")).toBe("**he|llo** x");
  });

  it("keeps a selection's direction", () => {
    const state = stateOf("say «hi» now");
    const backward = state.update({ selection: { anchor: 6, head: 4 } }).state;
    let after = backward;
    const dispatch = (tr: Transaction) => {
      after = tr.state;
    };
    FORMAT_COMMANDS.bold({ state: backward, dispatch } as unknown as EditorView);
    expect(after.selection.main).toMatchObject({ anchor: 8, head: 6 });
    FORMAT_COMMANDS.bold({ state, dispatch } as unknown as EditorView);
    expect(after.selection.main).toMatchObject({ anchor: 6, head: 8 });
  });
});

describe("headings", () => {
  // [case, level, text before, text after]
  it.each([
    ["makes a line a heading", 1, "hel|lo", "# hel|lo"],
    ["sets another level", 2, "# hel|lo", "## hel|lo"],
    ["keeps a heading set again", 1, "# hel|lo", "# hel|lo"],
    ["sets the highest level", 6, "hel|lo", "###### hel|lo"],
    ["removes a heading", 0, "### hel|lo", "hel|lo"],
    ["leaves a plain line plain", 0, "hel|lo", "hel|lo"],
    ["goes after a quote's marker", 1, "> hel|lo", "> # hel|lo"],
    ["goes after an indent", 1, "\thel|lo", "\t# hel|lo"],
    ["makes an empty line a heading, the caret after it", 1, "|", "# |"],
    ["skips a blank line among others", 1, "«one\n\ntwo»", "# «one\n\n# two»"],
    ["skips a line of spaces among others", 1, "«one\n  \ntwo»", "# «one\n  \n# two»"],
    // Obsidian 1.16: a list item's heading goes after its marker.
    ["goes after a bullet", 1, "- hel|lo", "- # hel|lo"],
    ["goes after a number", 1, "1. hel|lo", "1. # hel|lo"],
    ["goes after a task's box", 1, "- [ ] hel|lo", "- [ ] # hel|lo"],
    ["removes a list item's heading", 0, "- # hel|lo", "- hel|lo"],
    ["changes a line two selections share once", 1, "a|b|c", "# a|b|c"],
  ] as const)("%s", (_case, level, before, after) => {
    expect(run(setHeading(level), before)).toBe(after);
  });
});

// Each case is what Obsidian 1.15.1 gave for it.
describe("lists", () => {
  it.each([
    ["makes a line a bullet", "hel|lo", "- hel|lo"],
    ["removes a bullet", "- hel|lo", "hel|lo"],
    ["removes a bullet of another character", "* hel|lo", "hel|lo"],
    ["goes after a quote's marker", "> hel|lo", "> - hel|lo"],
    ["goes after an indent", "  hel|lo", "  - hel|lo"],
    ["removes a nested bullet, keeping its indent", "- a\n\t- b|", "- a\n\tb|"],
    ["makes a task a bullet", "- [x] hel|lo", "- hel|lo"],
    ["makes a numbered item a bullet", "1. hel|lo", "- hel|lo"],
    ["goes before a heading", "# hel|lo", "- # hel|lo"],
    ["makes an empty line a bullet, the caret after it", "|", "- |"],
    ["skips a blank line among others", "«one\n\ntwo»", "- «one\n\n- two»"],
    ["makes the other lines bullets where some are", "«- one\ntwo»", "«- one\n- two»"],
    ["removes the bullets of lines all bullets", "«- one\n- two»", "«one\ntwo»"],
    ["keeps a bullet's character among lines made bullets", "«* one\ntwo»", "«* one\n- two»"],
  ])("a bullet list %s", (_case, before, after) => {
    expect(apply("bulletList", before)).toBe(after);
  });

  it.each([
    ["numbers a line", "hel|lo", "1. hel|lo"],
    ["removes a number, whatever it is", "5. hel|lo", "hel|lo"],
    [
      "numbers lines from 1, skipping a blank one",
      "«one\n\ntwo\nthree»",
      "1. «one\n\n2. two\n3. three»",
    ],
    ["makes a task a numbered item", "- [ ] hel|lo", "1. hel|lo"],
    ["makes a bullet a numbered item", "- hel|lo", "1. hel|lo"],
    ["numbers an indented line", "1. a\n\tb|", "1. a\n\t1. b|"],
    ["removes the numbers of lines all numbered", "«1. one\n2) two»", "«one\ntwo»"],
  ])("a numbered list %s", (_case, before, after) => {
    expect(apply("orderedList", before)).toBe(after);
  });

  it.each([
    ["makes a line a task", "hel|lo", "- [ ] hel|lo"],
    ["checks a task", "- [ ] hel|lo", "- [x] hel|lo"],
    ["unchecks a task", "- [x] hel|lo", "- [ ] hel|lo"],
    ["unchecks a task checked with a capital", "- [X] hel|lo", "- [ ] hel|lo"],
    ["gives a bullet a box", "- hel|lo", "- [ ] hel|lo"],
    ["keeps a bullet's character", "* hel|lo", "* [ ] hel|lo"],
    ["gives a numbered item a box", "1. hel|lo", "1. [ ] hel|lo"],
    ["goes after a quote's marker", "> hel|lo", "> - [ ] hel|lo"],
    ["goes before a heading", "# hel|lo", "- [ ] # hel|lo"],
    ["gives a nested bullet a box", "- a\n\t- b|", "- a\n\t- [ ] b|"],
    ["makes an empty line a task, the caret after it", "|", "- [ ] |"],
    ["makes each line a task, skipping a blank one", "«one\n\ntwo»", "- [ ] «one\n\n- [ ] two»"],
    ["checks every task where some are not", "«- [ ] one\n- [x] two»", "«- [x] one\n- [x] two»"],
    ["checks tasks all unchecked", "«- [ ] one\n- [ ] two»", "«- [x] one\n- [x] two»"],
    ["unchecks tasks all checked", "«- [x] one\n- [x] two»", "«- [ ] one\n- [ ] two»"],
    // Among lines not all tasks, each changes on its own.
    ["takes a task's box and makes a line a task", "«- [ ] one\nthree»", "«- one\n- [ ] three»"],
    ["gives a bullet a box and takes a task's", "«- one\n- [ ] two»", "«- [ ] one\n- two»"],
  ])("a task %s", (_case, before, after) => {
    expect(apply("taskList", before)).toBe(after);
  });
});

// Each case is what Obsidian 1.15.1 gave for it.
describe("quotes", () => {
  it.each([
    ["quotes a line", "hel|lo", "> hel|lo"],
    ["unquotes a line", "> hel|lo", "hel|lo"],
    ["takes one level off a quote in a quote", "> > hel|lo", "> hel|lo"],
    ["unquotes a marker with no space", ">hel|lo", "hel|lo"],
    ["goes before a heading", "# hel|lo", "> # hel|lo"],
    ["goes before a bullet", "- hel|lo", "> - hel|lo"],
    ["quotes an empty line, the caret after it", "|", "> |"],
    ["quotes a blank line among others, as one quote", "«one\n\ntwo»", "> «one\n> \n> two»"],
    ["quotes the other lines where some are", "«> one\ntwo»", "«> one\n> two»"],
    ["unquotes lines all quoted but a blank one", "«> one\n\n> two»", "«one\n\ntwo»"],
  ])("%s", (_case, before, after) => {
    expect(apply("quote", before)).toBe(after);
  });
});

describe("links", () => {
  // Each case is what Obsidian 1.15.1 gave for it, but the empty link, which 1.16.1 removes.
  it.each([
    ["opens an empty link at a caret, the caret on its text", "a | b", "a [|]() b"],
    ["opens it inside a word, without the word", "hel|lo", "hel[|]()lo"],
    ["makes a selection the text, the caret on the address", "see «hello» x", "see [hello](|) x"],
    ["keeps a selection's spaces", "see «hello » x", "see [hello ](|) x"],
    ["makes a selected address the text too", "see «https://a.b» x", "see [https://a.b](|) x"],
    ["opens an empty link after an address", "see https://a.b| x", "see https://a.b[|]() x"],
    ["opens an empty link inside a link", "[hel|lo](https://a.b)", "[hel[|]()lo](https://a.b)"],
    ["removes an empty link pressed again", "a [|]() b", "a | b"],
    ["keeps a link that has an address", "a [|](x) b", "a [[|]()](x) b"],
    ["makes a link at each range", "«a» |", "[a](|) [|]()"],
  ])("%s", (_case, before, after) => {
    expect(apply("link", before)).toBe(after);
  });
});

describe("code blocks", () => {
  // Each case is what Obsidian 1.15.1 gave for it, but a block's removal, which is 1.16.1's.
  it.each([
    ["opens an empty block on an empty line, the caret inside", "|", "```\n|\n```"],
    ["opens it between lines", "a\n|\nb", "a\n```\n|\n```\nb"],
    ["opens one block over blank lines", "a\n«\n\n»\nb", "a\n```\n|\n```\n\nb"],
    ["fences a line, the caret kept", "hel|lo\nb", "```\nhel|lo\n```\nb"],
    ["fences the whole lines of a selection", "one «two\nthr»ee", "```\none «two\nthr»ee\n```"],
    ["fences a list item whole", "- hel|lo", "```\n- hel|lo\n```"],
    ["fences lines some of which are blank", "«one\n\ntwo»", "```\n«one\n\ntwo»\n```"],
    ["fences a quoted line whole", "> hel|lo", "```\n> hel|lo\n```"],
    ["removes the fences of the block the caret is in", "```js\nhel|lo\n```\nb", "hel|lo\nb"],
    ["removes them from a fence", "``|`\nhello\n```", "|hello"],
    ["removes an empty block", "```\n|\n```", "|"],
    ["keeps a list marker before the fence", "- ```\n  hel|lo\n  ```", "- hel|lo"],
    ["keeps a quote's markers", "> ```\n> hel|lo\n> ```", "> hel|lo"],
  ])("%s", (_case, before, after) => {
    expect(apply("codeBlock", before)).toBe(after);
  });
});

describe("formatsAt", () => {
  const at = (text: string) => [...formatsAt(stateOf(text))].sort();

  it.each([
    ["nothing in plain text", "pl|ain", []],
    ["bold inside a span", "**b|old**", ["bold"]],
    ["bold at a span's edge, which the command removes", "**bold**|", ["bold"]],
    ["bold in an empty pair", "**|**", ["bold"]],
    ["each format around a caret", "***b|oth***", ["bold", "italic"]],
    ["strikethrough and code", "~~`c|ode`~~", ["code", "strike"]],
    ["bold for a selection a span holds", "**a «b» c**", ["bold"]],
    ["nothing for a selection partly bold", "«a **b**»", []],
    ["nothing for a selection of spaces", "a«  »b", []],
    ["a link the caret is in", "[te|xt](https://a.b)", ["link"]],
    ["no link from just before one, where typing is outside it", "|[text](https://a.b)", []],
    ["nothing for a heading, which has a level instead", "## He|ad", []],
    ["a quote", "> qu|ote", ["quote"]],
    ["a bullet", "- it|em", ["bulletList"]],
    ["a numbered item", "1. it|em", ["orderedList"]],
    ["a task", "- [ ] it|em", ["taskList"]],
    ["a list item's heading in a quote", "> - # it|em", ["bulletList", "quote"]],
    ["a code block alone, whatever its lines start with", "```\n- it|em\n```", ["codeBlock"]],
    ["the first line of a selection", "«> one\n- two»", ["quote"]],
  ])("shows %s", (_case, text, formats) => {
    expect(at(text)).toEqual(formats);
  });

  it("is the pressed formats of the toolbar's state", () => {
    expect([...formatStateAt(stateOf("**b|old**")).pressed]).toEqual(["bold"]);
  });
});

describe("headingAt", () => {
  it.each([
    ["0 in plain text", "pl|ain", 0],
    ["a heading's level", "## He|ad", 2],
    ["the deepest level", "###### He|ad", 6],
    ["0 for seven hashes, which are text", "####### He|ad", 0],
    ["a list item's heading in a quote", "> - # it|em", 1],
    ["the first line of a selection", "«### one\n# two»", 3],
    ["0 in a code block, whatever its lines start with", "```\n# it|em\n```", 0],
  ] as const)("is %s", (_case, text, level) => {
    expect(headingAt(stateOf(text))).toBe(level);
  });

  it("is the heading of the toolbar's state", () => {
    expect(formatStateAt(stateOf("### He|ad")).heading).toBe(3);
  });
});

describe("formatStateAt", () => {
  it("says whether the selection's lines can be indented and unindented", () => {
    expect(formatStateAt(stateOf("- a\n- b|"))).toMatchObject({
      canIndent: true,
      canOutdent: false,
    });
    expect(formatStateAt(stateOf("- a\n\t- b|"))).toMatchObject({
      canIndent: false,
      canOutdent: true,
    });
  });

  it("names the commands of the table the selection is in, and none outside one", () => {
    const inTable = formatStateAt(stateOf("| a¦ |\n| :- |", [], "¦")).table;
    expect(inTable).toMatchObject({ align: "left", can: { rowBelow: true, rowAbove: false } });
    expect(formatStateAt(stateOf("a|")).table).toBeNull();
  });

  it("starts with nothing pressed, nothing to indent and no table", () => {
    expect(NO_FORMATS).toEqual({
      pressed: new Set(),
      heading: 0,
      canIndent: false,
      canOutdent: false,
      table: null,
    });
  });
});
