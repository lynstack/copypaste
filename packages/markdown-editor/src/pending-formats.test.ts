// @vitest-environment jsdom
import {
  EditorSelection,
  EditorState,
  StateEffect,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { defined } from "@copypaste/vitest-config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { typedPair } from "./auto-pair.ts";
import {
  FORMAT_COMMANDS,
  FORMAT_KEY_COMMANDS,
  type Format,
  formatsAt,
  formatStateChanged,
} from "./markdown-format.ts";
import { markdownKeys } from "./markdown-keys.ts";
import { leaveFormat, pendingAt } from "./pending-formats.ts";
import { marked, stateOf } from "../test/commands.ts";

/** What `formatStateChanged` said of each update, the last one last. */
const seen: boolean[] = [];
const changesSeen = EditorView.updateListener.of((update) => {
  seen.push(formatStateChanged(update));
});

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach((view) => view.destroy()));

/** An editor of `text` (`stateOf`) and what is done in it, each step giving its text (`marked`). */
function session(text: string, caret: "|" | "¦" = "|") {
  const state = stateOf(text, [markdownKeys, changesSeen], caret);
  const view = new EditorView({ state, parent: document.body });
  views.push(view);
  const now = () => marked(view.state, caret);
  const insert = (inserted: string, userEvent: string) => {
    view.dispatch(view.state.update(view.state.replaceSelection(inserted), { userEvent }));
    return now();
  };
  return {
    view,
    now,
    button: (format: Format) => (FORMAT_COMMANDS[format](view), now()),
    shortcut: (format: Format) => (FORMAT_KEY_COMMANDS[format](view), now()),
    type: (typed: string) => {
      for (const char of typed) {
        const pair = typedPair(view.state, char);
        if (pair) view.dispatch(pair);
        else insert(char, "input.type");
      }
      return now();
    },
    paste: (pasted: string) => insert(pasted, "input.paste"),
    press: (key: string) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      view.contentDOM.dispatchEvent(event);
      return now();
    },
    dispatch: (spec: TransactionSpec) => (view.dispatch(spec), now()),
    compose: () => (view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart")), now()),
    pressed: () => [...formatsAt(view.state)],
  };
}

// Each expectation is what Obsidian 1.16.2 gave, but those marked "ours".
describe("a format turned on away from any word", () => {
  it("writes nothing until text is typed, and shows as on", () => {
    const editor = session("say | now");
    expect(editor.button("bold")).toBe("say | now");
    expect(editor.pressed()).toEqual(["bold"]);
    expect(editor.type("h")).toBe("say **h|** now");
    expect(editor.type("i")).toBe("say **hi|** now");
    expect(editor.pressed()).toEqual(["bold"]);
  });

  it.each([
    ["italic", "a *x|* b"],
    ["strike", "a ~~x|~~ b"],
    ["code", "a `x|` b"],
  ] as const)("puts %s on the text typed", (format, after) => {
    const editor = session("a | b");
    editor.button(format);
    expect(editor.type("x")).toBe(after);
  });

  it("is off again once pressed twice", () => {
    const editor = session("a | b");
    editor.button("bold");
    expect(editor.shortcut("bold")).toBe("a | b");
    expect(editor.pressed()).toEqual([]);
    expect(editor.type("x")).toBe("a x| b");
  });

  it("waits with others, code's marks the innermost whatever the order", () => {
    const editor = session("a | b");
    editor.button("code");
    editor.button("strike");
    editor.button("bold");
    expect(editor.pressed()).toEqual(["bold", "strike", "code"]);
    expect(editor.type("x")).toBe("a **~~`x|`~~** b");
    expect(editor.press("Enter")).toBe("a **~~`x`~~**| b");
  });

  it("goes on alone once another that waited with it is off", () => {
    const editor = session("a | b");
    editor.button("bold");
    editor.button("italic");
    editor.button("bold");
    expect(editor.type("x")).toBe("a *x|* b");
  });

  it("goes on text in another format, inside it", () => {
    const editor = session("**a | b**");
    expect(editor.button("italic")).toBe("**a | b**");
    expect(editor.type("x")).toBe("**a *x|* b**");
  });

  it("waits through spaces typed, which stay outside its marks", () => {
    const editor = session("a|");
    editor.type(" ");
    editor.button("bold");
    expect(editor.type(" ")).toBe("a  |");
    expect(editor.pressed()).toEqual(["bold"]);
    expect(editor.type("x")).toBe("a  **x|**");
  });

  it.each([
    ["text", { from: 2, insert: "x" }, 0],
    ["text after a space", { from: 2, insert: " x" }, 0],
    ["text before a space", { from: 2, insert: "x " }, 0],
    ["a space over text", { from: 1, to: 2, insert: " " }, 0],
    ["spaces", { from: 2, insert: "  " }, 1],
  ])("once %s is typed, waits on for spaces alone", (_case, changes, left) => {
    const editor = session("a | b");
    editor.button("bold");
    editor.dispatch({ changes, userEvent: "input.type" });
    expect(pendingAt(editor.view.state).size).toBe(left);
  });

  it("goes on one line pasted, past the space it starts with", () => {
    const editor = session("a | b");
    editor.button("bold");
    expect(editor.paste(" some text")).toBe("a  **some text|** b");
  });

  it.each([
    ["lines pasted", "x\ny", "a x\ny| b"],
    ["spaces pasted", "  ", "a   | b"],
  ])("goes on no %s, and waits no more", (_case, pasted, after) => {
    const editor = session("a | b");
    editor.button("bold");
    expect(editor.paste(pasted)).toBe(after);
    expect(editor.pressed()).toEqual([]);
  });

  it("goes on a pair auto-pairing closes, the caret in it", () => {
    const editor = session("a |");
    editor.button("bold");
    expect(editor.type("(")).toBe("a **(|)**");
    expect(editor.type("x")).toBe("a **(x|)**");
    expect(editor.type(")")).toBe("a **(x)|**");
  });

  it("goes on what is typed at each caret", () => {
    const editor = session("a | b | c");
    editor.button("bold");
    expect(editor.type("x")).toBe("a **x|** b **x|** c");
    expect(editor.press("Enter")).toBe("a **x**| b **x**| c");
  });

  it("wraps the word at one caret, and waits at another", () => {
    const editor = session("h|ey | c");
    expect(editor.button("bold")).toBe("**h|ey** | c");
    expect(editor.type("x")).toBe("**hx|ey** **x|** c");
  });

  it("goes on text typed in a list, a quote and a table's cell", () => {
    const item = session("- |");
    item.button("bold");
    expect(item.type("x")).toBe("- **x|**");
    const quote = session("> a\n> |");
    quote.button("bold");
    expect(quote.type("x")).toBe("> a\n> **x|**");
    const cell = session("| a | b |\n| - | - |\n| 1 | ¦ |", "¦");
    cell.button("bold");
    expect(cell.type("x")).toBe("| a   | b     |\n| --- | ----- |\n| 1   | **x¦** |");
    // In a table, Enter is the table's.
    expect(cell.press("Enter")).toContain("| ¦");
  });

  it.each([
    ["the caret moves", { selection: { anchor: 0 } }],
    ["a line break is typed", { changes: { from: 2, insert: "\n" }, userEvent: "input" }],
    ["text is deleted", { changes: { from: 1, to: 2 }, userEvent: "delete.backward" }],
  ])("waits no more once %s", (_case, spec) => {
    const editor = session("a | b");
    editor.button("bold");
    editor.dispatch(spec);
    expect(editor.pressed()).toEqual([]);
  });

  it("waits on while another device edits, whose text it leaves plain", () => {
    const editor = session("a | b");
    editor.button("bold");
    expect(editor.dispatch({ changes: { from: 0, insert: "xy" } })).toBe("xya | b");
    expect(editor.type("z")).toBe("xya **z|** b");
  });

  it("puts nothing on text dropped elsewhere", () => {
    const editor = session("a | b");
    editor.button("bold");
    const drop = { changes: { from: 0, insert: "x" }, userEvent: "input.drop" };
    expect(editor.dispatch(drop)).toBe("xa | b");
  });

  it("puts nothing on what replaces a selection made since", () => {
    const editor = session("a | b");
    editor.button("bold");
    const replace = { changes: { from: 3, to: 4, insert: "x" }, userEvent: "input.type" };
    expect(editor.dispatch(replace)).toBe("a | x");
  });
});

describe("Enter after text typed in a format opened for it", () => {
  const bold = (text: string, typed: string) => {
    const editor = session(text);
    editor.button("bold");
    editor.type(typed);
    return editor;
  };

  it("goes past its closing marks, then starts a line", () => {
    const editor = bold("a | b", "hi");
    expect(editor.press("Enter")).toBe("a **hi**| b");
    expect(editor.view.state.sliceDoc()).toBe("a **hi** b");
    const item = bold("- |", "x");
    expect(item.press("Enter")).toBe("- **x**|");
    expect(item.press("Enter")).toBe("- **x**\n- |");
  });

  it("does so once the caret is back at the text's end", () => {
    const editor = bold("a | b", "hi");
    editor.dispatch({ selection: { anchor: 5 } });
    editor.dispatch({ selection: { anchor: 6 } });
    expect(editor.press("Enter")).toBe("a **hi**| b");
  });

  it("follows the text another device moves it by", () => {
    const editor = bold("- |", "hi");
    editor.dispatch({ changes: { from: 2, insert: "x " } });
    expect(editor.press("Enter")).toBe("- x **hi**|");
  });

  it("does so at each caret, and at none where one is elsewhere", () => {
    const editor = session("a | b | c");
    editor.button("bold");
    expect(editor.type("x")).toBe("a **x|** b **x|** c");
    const carets = editor.view.state.selection;
    const [first] = carets.ranges;
    editor.dispatch({
      selection: EditorSelection.create([defined(first), EditorSelection.cursor(12)]),
    });
    expect(leaveFormat(editor.view)).toBe(false);
    editor.dispatch({ selection: carets });
    expect(editor.press("Enter")).toBe("a **x**| b **x**| c");
  });

  it("follows the text its list's numbers move it by", () => {
    const text = [...Array(9)].map((_, index) => `${index + 1}. a`).join("\n");
    const editor = bold(`${text}\n9. |`, "x");
    expect(editor.now()).toBe(`${text}\n10. **x|**`);
    expect(editor.press("Enter")).toBe(`${text}\n10. **x**|`);
  });

  it("moves the caret alone, keeping it in view", () => {
    const { view } = bold("a |", "hi");
    const sent: Transaction[] = [];
    const watched = { state: view.state, dispatch: (tr: Transaction) => sent.push(tr) };
    expect(leaveFormat(watched as unknown as EditorView)).toBe(true);
    expect(sent.map((tr) => [tr.docChanged, tr.scrollIntoView, tr.isUserEvent("select")])).toEqual([
      [false, true, true],
    ]);
  });

  it.each([
    [
      "from inside the text",
      (editor: ReturnType<typeof bold>) => editor.dispatch({ selection: { anchor: 5 } }),
      "- **h\n- |i**",
    ],
    [
      "once its closing marks are gone",
      (editor: ReturnType<typeof bold>) => editor.dispatch({ changes: { from: 6, to: 8 } }),
      "- **hi\n- |",
    ],
    [
      "with a selection",
      (editor: ReturnType<typeof bold>) => editor.dispatch({ selection: { anchor: 5, head: 6 } }),
      // Left to the browser.
      "- **h«i»**",
    ],
  ])("leaves the caret in the marks %s", (_case, before, after) => {
    const editor = bold("- |", "hi");
    before(editor);
    expect(editor.press("Enter")).toBe(after);
  });

  it("starts a line in a format typed by hand, or once the caret has left its line", () => {
    expect(session("- **hi|**").press("Enter")).toBe("- **hi\n- |**");
    const editor = bold("- |\n- b", "hi");
    editor.dispatch({ selection: { anchor: 11 } });
    editor.dispatch({ selection: { anchor: 6 } });
    expect(editor.press("Enter")).toBe("- **hi\n- |**\n- b");
    const below = bold("- a\n- |", "hi");
    below.dispatch({ selection: { anchor: 0 } });
    below.dispatch({ selection: { anchor: 10 } });
    expect(below.press("Enter")).toBe("- a\n- **hi\n- |**");
  });

  it("does nothing in text turned read-only", () => {
    const editor = bold("a |", "hi");
    editor.dispatch({ effects: StateEffect.appendConfig.of(EditorState.readOnly.of(true)) });
    expect(leaveFormat(editor.view)).toBe(false);
    expect(editor.now()).toBe("a **hi|**");
  });
});

describe("formatStateChanged", () => {
  it("says so of an edit, a move of the caret and a format that waits, and of nothing else", () => {
    const editor = session("a | b");
    editor.dispatch({ effects: StateEffect.define<null>().of(null) });
    expect(seen.at(-1)).toBe(false);
    editor.button("bold");
    expect(seen.at(-1)).toBe(true);
    editor.dispatch({ changes: { from: 0, insert: "x" } });
    expect(seen.at(-1)).toBe(true);
    editor.dispatch({ selection: { anchor: 0 } });
    editor.dispatch({ selection: { anchor: 1 } });
    expect(seen.at(-1)).toBe(true);
  });
});

describe("text an IME composes", () => {
  it("goes between marks put in as the composition starts", () => {
    const editor = session("a | b");
    editor.button("bold");
    editor.button("italic");
    expect(editor.compose()).toBe("a ***|*** b");
    const composed = { changes: { from: 5, insert: "xin" }, selection: { anchor: 8 } };
    editor.dispatch({ ...composed, userEvent: "input.type.compose" });
    expect(editor.now()).toBe("a ***xin|*** b");
    expect(editor.press("Enter")).toBe("a ***xin***| b");
  });

  it("goes in at each caret, but where one is in the format", () => {
    const editor = session("h|ey | c");
    editor.button("bold");
    expect(editor.compose()).toBe("**h|ey** **|** c");
  });

  it("stays as composed where no format waits, or in read-only text", () => {
    expect(session("a | b").compose()).toBe("a | b");
    const editor = session("a | b");
    editor.button("bold");
    editor.dispatch({ effects: StateEffect.appendConfig.of(EditorState.readOnly.of(true)) });
    expect(editor.compose()).toBe("a | b");
  });

  it("is left alone where it comes with no start", () => {
    const editor = session("a | b");
    editor.button("bold");
    editor.dispatch({
      changes: { from: 2, insert: "x" },
      selection: { anchor: 3 },
      userEvent: "input.type.compose",
    });
    expect(editor.now()).toBe("a x| b");
  });
});

// Ours: Android's keyboards compose all text, which a change beside it breaks.
describe("on Android", () => {
  it("opens an empty pair at once, which Enter leaves", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Linux; Android 16)" });
    const editor = session("a | b");
    expect(editor.button("bold")).toBe("a **|** b");
    expect(editor.button("italic")).toBe("a ***|*** b");
    editor.dispatch({
      changes: { from: 5, insert: "x" },
      selection: { anchor: 6 },
      userEvent: "input.type.compose",
    });
    expect(editor.press("Enter")).toBe("a ***x***| b");
  });
});
