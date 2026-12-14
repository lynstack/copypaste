import {
  EditorSelection,
  EditorState,
  type SelectionRange,
  type Transaction,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { FORMAT_COMMANDS, FORMATS, formatsAt, unavailableAt, type Format } from "./markdown-format";
import { markdownSyntax } from "./markdown-syntax";

/** A state of `text`, with a caret at each `|` and a selection between each `«` and `»`. */
function stateOf(text: string, readOnly = false) {
  const doc = text.replace(/[|«»]/g, "");
  const ranges: SelectionRange[] = [];
  let removed = 0;
  let opened = 0;
  for (const [i, ch] of [...text].entries()) {
    const pos = i - removed;
    if (ch === "|") ranges.push(EditorSelection.cursor(pos));
    if (ch === "«") opened = pos;
    if (ch === "»") ranges.push(EditorSelection.range(opened, pos));
    if ("|«»".includes(ch)) removed++;
  }
  return EditorState.create({
    doc,
    selection: EditorSelection.create(ranges),
    extensions: [
      markdownSyntax,
      EditorState.readOnly.of(readOnly),
      EditorState.allowMultipleSelections.of(true),
    ],
  });
}

/** Whether the last format applied asked to scroll its selection into view. */
let scrolled = false;

/** The text after `format`, with carets as `|` and selections in `« »`; null if it passed. */
function apply(format: Format, text: string, readOnly = false): string | null {
  let state = stateOf(text, readOnly);
  scrolled = false;
  const dispatch = (tr: Transaction) => {
    state = tr.state;
    scrolled = tr.scrollIntoView;
  };
  // Commands read only `state` and `dispatch` from the view.
  const handled = FORMAT_COMMANDS[format]({ state, dispatch } as unknown as EditorView);
  if (!handled) return null;
  // Ranges from the last, so each one's positions hold as the earlier ones' marks go in.
  return state.selection.ranges.reduceRight(
    (marked, { from, to, empty }) =>
      empty
        ? `${marked.slice(0, from)}|${marked.slice(from)}`
        : `${marked.slice(0, from)}«${marked.slice(from, to)}»${marked.slice(to)}`,
    state.doc.toString(),
  );
}

describe("every format", () => {
  it.each(FORMATS)("%s changes nothing in read-only text", (format) => {
    expect(apply(format, "say «hi»", true)).toBeNull();
  });

  it.each(FORMATS)("%s scrolls to the selection", (format) => {
    apply(format, "say «hi»");
    expect(scrolled).toBe(true);
  });
});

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
    ["italic", "say *«hi»* now", "say «hi» now"],
    ["strike", "say ~~h|i~~ now", "say h|i now"],
    ["code", "say `h|i` now", "say h|i now"],
  ] as const)("removes %s's markup where the selection is all of it", (format, before, after) => {
    expect(apply(format, before)).toBe(after);
  });

  // [case, text before, text after], with Bold; the other inline formats follow the same rules.
  it.each([
    // A caret outside a span.
    ["wraps the word at a caret, keeping the caret in it", "say h|i now", "say **h|i** now"],
    ["wraps the word from its first letter", "say |hi now", "say **|hi** now"],
    ["wraps the word from its last letter", "say hi| now", "say **hi|** now"],
    ["finds the word at a caret on any line", "first\nsay h|i", "first\nsay **h|i**"],
    ["opens an empty pair away from a word", "say | now", "say **|** now"],
    ["removes an empty pair pressed again", "say **|** now", "say | now"],
    ["goes back into a span the caret is just after", "**abc**| now", "**abc|** now"],
    ["goes into a span the caret is just before", "say |**abc**", "say **|abc**"],
    // A caret inside a span.
    [
      "steps out past the span's end, as typing on stops being bold",
      "**abc|** now",
      "**abc**| now",
    ],
    ["steps out before the span's start", "say **|abc**", "say |**abc**"],
    [
      "unbolds the word at a caret alone, splitting its span",
      "**one tw|o three**",
      "**one** tw|o **three**",
    ],
    ["unbolds a first word", "**o|ne two**", "o|ne **two**"],
    ["unbolds a last word", "**one t|wo**", "**one** t|wo"],
    ["unbolds a span of one word", "a **b|c** d", "a b|c d"],
    // A selection.
    ["leaves the spaces at a selection's edges outside", "say« hi »now", "say **«hi»** now"],
    ["leaves spaces of any count at either edge", "say«  hi »now", "say  **«hi»** now"],
    ["changes nothing for a selection of spaces", "a«  »b", "a«  »b"],
    ["unbolds a selection that is the whole span", "say «**hi**» now", "say «hi» now"],
    ["unbolds part of a span, splitting it", "**one «two» three**", "**one** «two» **three**"],
    ["unbolds part of a word", "**ab«cd»ef**", "**ab**«cd»**ef**"],
    ["bolds a selection partly bold, merging its spans", "«a **b** c»", "**«a b c»**"],
    [
      "merges a span the selection runs into",
      "some **bold «text** on it»",
      "some **bold «text on it»**",
    ],
    ["bolds each line of a selection", "«one\ntwo»", "**«one**\n**two»**"],
    [
      "bolds each line after its marker, skipping blank lines",
      "- «one\n\n- two»",
      "- **«one**\n\n- **two»**",
    ],
    ["unbolds lines all bold", "**«one**\n**two»**", "«one\ntwo»"],
    ["bolds every line where some are not bold", "**«one**\ntwo»", "**«one**\n**two»**"],
    [
      "bolds lines after any line markup",
      "«> one\n  two\n# three»",
      "> **«one**\n  **two**\n# **three»**",
    ],
    ["bolds a selection that runs past a span's end", "«**a**b»", "«**ab»**"],
    ["bolds a selection that starts before a span", "«b**a**»", "**«ba»**"],
    ["merges a span a word touches", "**a**b|c", "**ab|c**"],
    ["merges a span a selection touches", "**a**«b»", "**a«b»**"],
    // Several carets.
    ["wraps at each caret", "a|b c|d", "**a|b** **c|d**"],
    ["wraps a word two carets share once", "h|el|lo", "**h|el|lo**"],
    ["unbolds a word two carets share once", "**h|el|lo**", "h|el|lo"],
    ["unbolds the words of one span at each caret", "**o|ne t|wo three**", "o|ne t|wo **three**"],
    ["unbolds a selection and a caret in one span", "**a «b» c|d**", "**a** «b» c|d"],
    ["bolds a selection and a caret's word that overlap once", "«a b»c|", "**«a b»c|**"],
    ["bolds a caret's word and a selection that touch once", "a|b«-cd»", "**a|b«-cd»**"],
    ["unbolds at one caret and bolds at another", "**a|b** c|d", "a|b **c|d**"],
    ["bolds at one caret and unbolds at another", "a|b **c|d**", "**a|b** c|d"],
    // Where one caret takes a span's format off and a selection puts it on, the caret wins.
    ["leaves a span a caret unbolds to that caret", "«x **a» b|c**", "«x **a»** b|c"],
    // A run of the mark's character longer than a pair is no empty pair.
    ["opens a pair in a run longer on the left", "say ***|** now", "say *****|**** now"],
    ["opens a pair in a run longer on the right", "say **|*** now", "say ****|***** now"],
  ])("%s", (_, before, after) => {
    expect(apply("bold", before)).toBe(after);
  });

  it("puts italic in an empty bold pair, a longer run than its own", () => {
    expect(apply("italic", "say **|** now")).toBe("say ***|*** now");
  });

  it.each([
    ["forward", 4, 6, { anchor: 6, head: 8 }],
    ["backward", 6, 4, { anchor: 8, head: 6 }],
  ])("keeps a selection made %s pointing that way", (_, anchor, head, after) => {
    let state = stateOf("say «hi» now");
    state = state.update({ selection: EditorSelection.single(anchor, head) }).state;
    const dispatch = (tr: Transaction) => {
      state = tr.state;
    };
    FORMAT_COMMANDS.bold({ state, dispatch } as unknown as EditorView);
    expect(state.doc.toString()).toBe("say **hi** now");
    expect(state.selection.main).toMatchObject(after);
  });

  it.each([
    ["italic", "say *|* now"],
    ["strike", "say ~~|~~ now"],
    ["code", "say `|` now"],
  ] as const)("removes %s's empty pair pressed again", (format, before) => {
    expect(apply(format, before)).toBe("say | now");
  });

  it("refuses where the main selection is in code", () => {
    expect(apply("bold", "```\nsay h|i\n```")).toBeNull();
    expect(apply("italic", "a\n\n    say h|i")).toBeNull();
    expect(apply("bold", "```\nsay «hi»\n```")).toBeNull();
    expect(apply("bold", "say `h|i` now")).toBeNull();
  });

  it("leaves code alone where it formats around it", () => {
    expect(apply("bold", "a|b\n```\nc|d\n```")).toBe("**a|b**\n```\nc|d\n```");
    // The selection keeps to the text it formatted.
    expect(apply("bold", "«a\n```\nb\n```»")).toBe("**«a»**\n```\nb\n```");
  });
});

describe("headings", () => {
  it("steps a line through levels 1, 2 and 3, then back to text", () => {
    expect(apply("heading", "Ti|tle")).toBe("# Ti|tle");
    expect(apply("heading", "# Ti|tle")).toBe("## Ti|tle");
    expect(apply("heading", "## Ti|tle")).toBe("### Ti|tle");
    expect(apply("heading", "### Ti|tle")).toBe("Ti|tle");
  });

  it("changes a line two carets share once", () => {
    expect(apply("heading", "a|b|")).toBe("# a|b|");
  });

  it("keeps a line's indent before the heading", () => {
    expect(apply("heading", "  Ti|tle")).toBe("  # Ti|tle");
  });

  it("gives every line the level after the first line's", () => {
    expect(apply("heading", "# «one\ntwo»")).toBe("## «one\n## two»");
  });

  it("goes after a quote or list marker", () => {
    expect(apply("heading", "> Ti|tle")).toBe("> # Ti|tle");
    expect(apply("heading", "- Ti|tle")).toBe("- # Ti|tle");
  });

  it("skips blank lines among others", () => {
    expect(apply("heading", "«a\n\nb»")).toBe("# «a\n\n# b»");
    expect(apply("heading", "a\n|\nb")).toBe("a\n# |\nb");
  });
});

describe("quotes", () => {
  it("quotes each line the selection covers", () => {
    expect(apply("quote", "«one\ntwo»")).toBe("> «one\n> two»");
  });

  it("unquotes lines all quoted", () => {
    expect(apply("quote", "> «one\n> two»")).toBe("«one\ntwo»");
  });

  it("quotes every line where some are not quoted yet", () => {
    expect(apply("quote", "> «one\ntwo»")).toBe("> > «one\n> two»");
  });

  it("unquotes past a blank line, an indent, and a marker with no space", () => {
    expect(apply("quote", "  > «one\n  \n>two»")).toBe("«one\n  \ntwo»");
  });

  it("starts a quote on a blank line", () => {
    expect(apply("quote", "|")).toBe("> |");
    expect(apply("quote", "a\n|\nb")).toBe("a\n> |\nb");
  });

  it("leaves out a line the selection only reaches the start of", () => {
    expect(apply("quote", "«one\n»two")).toBe("> «one\n»two");
  });
});

describe("lists", () => {
  it("makes each line an item, numbering an ordered list", () => {
    expect(apply("bulletList", "«one\ntwo»")).toBe("- «one\n- two»");
    expect(apply("orderedList", "«one\ntwo»")).toBe("1. «one\n2. two»");
    expect(apply("taskList", "«one\ntwo»")).toBe("- [ ] «one\n- [ ] two»");
  });

  it("turns items of one kind into another", () => {
    expect(apply("orderedList", "- o|ne")).toBe("1. o|ne");
    expect(apply("bulletList", "- [x] o|ne")).toBe("- o|ne");
  });

  it("removes the markers of a list already of that kind", () => {
    expect(apply("bulletList", "- o|ne")).toBe("o|ne");
    expect(apply("taskList", "- [x] o|ne")).toBe("o|ne");
  });

  it("keeps indent and quote markers, and skips blank lines", () => {
    expect(apply("bulletList", "> «one\n\n> two»")).toBe("> - «one\n\n> - two»");
    expect(apply("bulletList", "  o|ne")).toBe("  - o|ne");
  });

  it("makes every line an item where some are of another kind", () => {
    expect(apply("bulletList", "- «one\n1. two»")).toBe("- «one\n- two»");
  });

  it("numbers items past a blank line of spaces, which it skips", () => {
    expect(apply("orderedList", "«one\n   \ntwo»")).toBe("1. «one\n   \n2. two»");
  });

  it("changes a line two carets share once", () => {
    expect(apply("bulletList", "o|n|e")).toBe("- o|n|e");
  });

  it("starts an item on an empty line", () => {
    expect(apply("bulletList", "|")).toBe("- |");
  });
});

describe("line formats in code", () => {
  it.each(["heading", "quote", "bulletList", "orderedList", "taskList"] as const)(
    "%s refuses where every line it would change is code, a fence's included",
    (format) => {
      expect(apply(format, "```sh\n# in|stall\n```")).toBeNull();
      expect(apply(format, "a\n\n    - n|ot")).toBeNull();
      expect(apply(format, "- ``|`\n  x\n  ```")).toBeNull();
    },
  );

  it("changes no line of a code block another caret is on", () => {
    expect(apply("heading", "a|\n```\n# b|\n```")).toBe("# a|\n```\n# b|\n```");
  });

  it("changes the lines around a code block a selection covers", () => {
    expect(apply("bulletList", "«a\n```\nb\n```\nc»")).toBe("- «a\n```\nb\n```\n- c»");
  });
});

describe("links", () => {
  it("makes the selection a link's text and selects its address", () => {
    expect(apply("link", "see «docs» here")).toBe("see [docs](«https://») here");
  });

  it("makes a selected address a link's target, the caret on its text", () => {
    expect(apply("link", "«https://example.com»")).toBe("[|](https://example.com)");
  });

  it("opens an empty link at a caret", () => {
    expect(apply("link", "see |")).toBe("see [|](https://)");
  });

  it("removes a link the caret is in, keeping its text", () => {
    expect(apply("link", "see [do|cs](https://a.b) now")).toBe("see do|cs now");
  });

  it("refuses in code", () => {
    expect(apply("link", "```\nsee h|ere\n```")).toBeNull();
    expect(apply("link", "see `h|ere`")).toBeNull();
  });

  it("leaves a selection in a code block alone while linking at another", () => {
    expect(apply("link", "«see»\n```\n«co»de\n```")).toBe("[see](«https://»)\n```\n«co»de\n```");
  });

  it("makes an address at a caret a link's target, the caret on its text", () => {
    expect(apply("link", "go https:|//x.y now")).toBe("go [|](https://x.y) now");
  });
});

describe("code blocks", () => {
  it("fences the lines the selection covers", () => {
    expect(apply("codeBlock", "«a\nb»")).toBe("```\n«a\nb»\n```");
  });

  it("opens an empty block on a blank line, with the caret inside", () => {
    expect(apply("codeBlock", "|")).toBe("```\n|\n```");
    expect(apply("codeBlock", "text\n  |")).toBe("text\n```\n|\n```");
  });

  it("fences lines with blank ones among them, which an empty block would replace", () => {
    expect(apply("codeBlock", "«a\n  \nb»")).toBe("```\n«a\n  \nb»\n```");
  });

  it("removes the one fence of a block nothing closes", () => {
    expect(apply("codeBlock", "``|`\ntext")).toBe("|text");
  });

  it("removes the fences of the block the caret is in", () => {
    expect(apply("codeBlock", "x\n```\nco|de\n```\ny")).toBe("x\nco|de\ny");
  });

  it("keeps the list marker or quote its fences sit in", () => {
    expect(apply("codeBlock", "- ```\n  |x\n  ```")).toBe("- |x");
    expect(apply("codeBlock", "> ```\n> |x\n> ```")).toBe("> |x");
    expect(apply("codeBlock", "a\n- ```\n  |x\n  ```")).toBe("a\n- |x");
  });

  it("keeps the indent of the code's own first line", () => {
    expect(apply("codeBlock", "a\n```\n  |x\n```")).toBe("a\n  |x");
  });

  it("refuses in an indented code block, and on lines only partly code", () => {
    expect(apply("codeBlock", "a\n\n    co|de")).toBeNull();
    expect(apply("codeBlock", "«a\n```\nb»\n```")).toBeNull();
  });

  it("removes a fence nothing closes on the last line", () => {
    expect(apply("codeBlock", "a\n``|`")).toBe("a\n|");
  });

  it("fences quoted lines inside their quote", () => {
    expect(apply("codeBlock", "> |a")).toBe("> ```\n> |a\n> ```");
  });
});

describe("formatsAt", () => {
  const at = (text: string) => [...formatsAt(stateOf(text))].sort();

  it("names the inline formats around the caret", () => {
    expect(at("**bold *bo|th***")).toEqual(["bold", "italic"]);
    expect(at("`co|de`")).toEqual(["code"]);
    expect(at("~~s~~ [l|ink](https://a.b)")).toEqual(["link"]);
  });

  it("names the line's formats", () => {
    expect(at("## Ti|tle")).toEqual(["heading"]);
    expect(at("> - [ ] ta|sk")).toEqual(["quote", "taskList"]);
    expect(at("1. o|ne")).toEqual(["orderedList"]);
    expect(at("```\nco|de\n```")).toEqual(["codeBlock"]);
  });

  it("names no line format inside a code block", () => {
    expect(at("```sh\n# in|stall\n```")).toEqual(["codeBlock"]);
    expect(at("a\n\n    # n|ot")).toEqual([]);
  });

  it("names no span at a caret outside its marks, where typing isn't in it", () => {
    expect(at("a |**bold** b")).toEqual([]);
    expect(at("a **bold**| b")).toEqual([]);
    expect(at("[link](https://a.b)|")).toEqual([]);
  });

  it("names a span at a caret inside its marks, and an empty pair, where typing is in it", () => {
    expect(at("a **bold|** b")).toEqual(["bold"]);
    expect(at("a **|bold** b")).toEqual(["bold"]);
    expect(at("a **|** b")).toEqual(["bold"]);
  });

  it("names a format all of a selection's text is in, its spaces and marks aside", () => {
    expect(at("«**a** **b**»")).toEqual(["bold"]);
    expect(at("«a **b** c»")).toEqual([]);
    expect(at("**«one**\n**two»**")).toEqual(["bold"]);
    expect(at("a«  »b")).toEqual([]);
  });

  it("names none in plain text", () => {
    expect(at("pl|ain")).toEqual([]);
  });
});

describe("unavailableAt", () => {
  const off = (text: string) => [...unavailableAt(stateOf(text))].sort();
  const allBut = (...kept: Format[]) => FORMATS.filter((f) => !kept.includes(f)).sort();

  it.each([
    ["plain text", "pl|ain", []],
    [
      "a fenced code block, which only its own button removes",
      "```\nco|de\n```",
      allBut("codeBlock"),
    ],
    ["a fence's line", "``|`\ncode\n```", allBut("codeBlock")],
    ["an indented code block, which no button removes", "a\n\n    co|de", allBut()],
    [
      "a selection partly in a code block, whose other lines still take line and inline formats",
      "«a\n```\nb»\n```",
      ["codeBlock", "link"],
    ],
    [
      "inline code, which holds no other format",
      "say `co|de`",
      ["bold", "italic", "link", "strike"],
    ],
    ["a selection ending in inline code", "«say `co»de`", ["bold", "italic", "link", "strike"]],
    ["a caret just after inline code", "say `code`|", []],
    ["a caret just before inline code", "say |`code`", []],
  ] as const)("names in %s", (_, text, unavailable) => {
    expect(off(text)).toEqual(unavailable);
  });
});
