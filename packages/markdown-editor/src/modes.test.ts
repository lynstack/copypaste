// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { editorOf } from "../test/editor.ts";

const NOTE = [
  "# Title",
  "",
  "say **bold** and [site](https://a.test)",
  "",
  "- item",
  "- [x] done",
  "",
  "> quoted",
  "",
  "---",
  "",
  "```",
  "let a;",
  "```",
  "",
  "| A | B |",
  "| - | - |",
  "| 1 | 2 |",
  "",
  "end",
].join("\n");

/** What `NOTE` shows where each kind of element is, the caret on its last line. */
function drawn(editor: ReturnType<typeof editorOf>) {
  editor.caretAt(editor.text().length);
  const all = (selector: string) => editor.field().querySelectorAll(selector).length;
  return {
    heading: editor.styled("cm-md-heading"),
    strong: editor.styled("cm-md-strong"),
    link: editor.styled("cm-md-link"),
    bullets: all(".cm-md-bullet"),
    boxes: editor.boxes().length,
    struck: editor.styled("cm-md-done"),
    quoteBars: all(".cm-md-quote"),
    rules: all("hr.cm-md-rule"),
    codeLines: editor.styled("cm-md-block"),
    flairs: all(".cm-md-code-flair"),
    gridRows: all(".cm-md-table-row"),
    typedRows: editor.styled("cm-md-source-table"),
  };
}

describe("the modes Markdown shows in", () => {
  it("draws Live Preview formatted, the syntax hidden off the selection", () => {
    expect(drawn(editorOf(NOTE))).toEqual({
      heading: ["Title"],
      strong: ["bold"],
      link: ["site"],
      bullets: 1,
      boxes: 1,
      struck: ["done"],
      quoteBars: 1,
      rules: 1,
      codeLines: ["", "let a;", ""],
      flairs: 1,
      gridRows: 2,
      typedRows: [],
    });
  });

  // As measured in Obsidian 1.15.1's Source mode: styled, every character shown, no widget, no
  // bar beside a quote, a table's lines in a fixed-width font.
  it("draws Source mode as typed, styled, with no widget, bar or grid", () => {
    expect(drawn(editorOf(NOTE, { mode: "source" }))).toEqual({
      heading: ["# Title"],
      strong: ["**bold**"],
      link: ["[site](https://a.test)"],
      bullets: 0,
      boxes: 0,
      struck: [],
      quoteBars: 0,
      rules: 0,
      codeLines: ["```", "let a;", "```"],
      flairs: 0,
      gridRows: 0,
      typedRows: ["| A | B |", "| - | - |", "| 1 | 2 |"],
    });
  });

  it("draws Reading view formatted", () => {
    const live = drawn(editorOf(NOTE));
    expect(drawn(editorOf(NOTE, { mode: "reading", readOnly: true }))).toEqual(live);
  });

  it.each([
    ["a span", "say **bold** end", 6, "cm-md-strong", ["bold"]],
    ["a heading's line", "# Title", 3, "cm-md-heading", ["Title"]],
    ["a link", "[site](https://a.test)", 2, "cm-md-link", ["site"]],
    ["a code block", "```\ncode\n```", 5, "cm-md-block", ["", "code", ""]],
    ["a table's cell", "| **a** |\n| - |", 5, "cm-md-strong", ["a"]],
  ])("shows no syntax in Reading view with the selection in %s", (_case, text, at, cls, shown) => {
    const editor = editorOf(text, { mode: "reading", readOnly: true });
    editor.caretAt(at);
    expect(editor.styled(cls)).toEqual(shown);
    editor.view.dispatch({ selection: { anchor: 0, head: text.length } });
    expect(editor.styled(cls)).toEqual(shown);
  });

  it("draws the text again when its mode changes, the selection where it was", () => {
    const editor = editorOf("say **bold**\n\n```\ncode\n```\n\n| a |\n| - |\n\nend");
    editor.caretAt(editor.text().length);
    const shows = () => ({
      strong: editor.styled("cm-md-strong"),
      code: editor.styled("cm-md-block"),
      gridRows: editor.field().querySelectorAll(".cm-md-table-row").length,
    });
    const formatted = { strong: ["bold"], code: ["", "code", ""], gridRows: 1 };
    expect(shows()).toEqual(formatted);
    editor.show("source");
    expect(shows()).toEqual({ strong: ["**bold**"], code: ["```", "code", "```"], gridRows: 0 });
    editor.show("live");
    expect(shows()).toEqual(formatted);
  });

  it("styles only a table's own lines as typed in Source mode", () => {
    const editor = editorOf("before\n\n| a |\n| - |\n| 1 |\nafter", { mode: "source" });
    expect(editor.styled("cm-md-source-table")).toEqual(["| a |", "| - |", "| 1 |"]);
  });

  it("continues a list on Enter in Source mode, as in Live Preview", () => {
    const editor = editorOf("- one", { mode: "source" });
    editor.caretAt(5);
    expect(editor.press("Enter")).toBe(false);
    expect(editor.text()).toBe("- one\n- ");
  });

  it("leaves a table's keys and formatting to its text in Source mode", () => {
    const text = "| a | b |\n| - | - |\n| 1 | 2 |";
    const editor = editorOf(text, { mode: "source" });
    editor.caretAt(2);
    // Tab is no key of a table there, and moves focus as on any line.
    expect(editor.press("Tab")).toBe(true);
    expect(editor.caret()).toBe(2);
    editor.type(3, "x");
    expect(editor.text()).toBe("| ax | b |\n| - | - |\n| 1 | 2 |");
  });
});

describe("a press on a link", () => {
  const TEXT = "see [site](https://a.test) and https://b.test or [bad](javascript:x) end";
  const opened = () => vi.spyOn(window, "open").mockReturnValue(null);
  const linkOf = (editor: ReturnType<typeof editorOf>, text: string) =>
    defined(
      Array.from(editor.field().querySelectorAll(".cm-md-link")).find(
        (el) => el.textContent === text,
      ),
    );
  const NEW_TAB = ["_blank", "noopener,noreferrer"];
  /** The press opened the link and went no further: the caret stays where it was. */
  const TAKEN = { taken: true };
  /** The press was the editor's, to place the caret or select by. */
  const LEFT = { taken: false };

  it.each([
    ["a link drawn with its syntax hidden", "site", "https://a.test/"],
    ["a bare address", "https://b.test", "https://b.test/"],
  ])("opens %s", (_case, text, url) => {
    const open = opened();
    const editor = editorOf(TEXT);
    editor.caretAt(TEXT.length);
    expect(editor.mouseDown(linkOf(editor, text))).toEqual(TAKEN);
    expect(open.mock.calls).toEqual([[url, ...NEW_TAB]]);
  });

  it("opens a link whose syntax shows only with Ctrl held", () => {
    const open = opened();
    const editor = editorOf(TEXT);
    editor.caretAt(6);
    const link = linkOf(editor, "[site](https://a.test)");
    expect(editor.mouseDown(link)).toEqual(LEFT);
    expect(open).not.toHaveBeenCalled();
    expect(editor.mouseDown(link, 0, { ctrlKey: true })).toEqual(TAKEN);
    expect(open.mock.calls).toEqual([["https://a.test/", ...NEW_TAB]]);
  });

  it("opens a link whose syntax shows with Cmd held on Apple devices, where Ctrl opens a menu", () => {
    const open = opened();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh");
    const editor = editorOf(TEXT);
    editor.caretAt(6);
    const link = linkOf(editor, "[site](https://a.test)");
    expect(editor.mouseDown(link, 0, { ctrlKey: true })).toEqual(LEFT);
    expect(open).not.toHaveBeenCalled();
    expect(editor.mouseDown(link, 0, { metaKey: true })).toEqual(TAKEN);
    expect(open.mock.calls).toEqual([["https://a.test/", ...NEW_TAB]]);
  });

  it.each([
    ["Shift held, which selects", 0, { shiftKey: true }],
    ["Alt held", 0, { altKey: true }],
    ["another button", 2, {}],
  ])("opens nothing with %s", (_case, button, held) => {
    const open = opened();
    const editor = editorOf(TEXT);
    editor.caretAt(TEXT.length);
    expect(editor.mouseDown(linkOf(editor, "site"), button, held)).toEqual(LEFT);
    expect(open).not.toHaveBeenCalled();
  });

  it("opens no address that is not the web's or mail's", () => {
    const open = opened();
    const editor = editorOf(TEXT);
    editor.caretAt(TEXT.length);
    const link = linkOf(editor, "bad");
    expect(editor.mouseDown(link)).toEqual(LEFT);
    expect(editor.mouseDown(link, 0, { ctrlKey: true })).toEqual(LEFT);
    expect(open).not.toHaveBeenCalled();
  });

  it("opens nothing on a press beside a link", () => {
    const open = opened();
    const editor = editorOf(TEXT);
    editor.caretAt(TEXT.length);
    expect(editor.mouseDown(editor.field())).toEqual(LEFT);
    expect(open).not.toHaveBeenCalled();
  });

  it("opens a link by a plain press in Reading view, whatever is selected", () => {
    const open = opened();
    const editor = editorOf(TEXT, { mode: "reading", readOnly: true });
    editor.caretAt(6);
    expect(editor.mouseDown(linkOf(editor, "site"))).toEqual(TAKEN);
    expect(open.mock.calls).toEqual([["https://a.test/", ...NEW_TAB]]);
  });

  it("opens a link only with Ctrl held in Source mode, where every link's syntax shows", () => {
    const open = opened();
    const editor = editorOf(TEXT, { mode: "source" });
    editor.caretAt(TEXT.length);
    const link = linkOf(editor, "[site](https://a.test)");
    expect(editor.mouseDown(link)).toEqual(LEFT);
    expect(open).not.toHaveBeenCalled();
    expect(editor.mouseDown(link, 0, { ctrlKey: true })).toEqual(TAKEN);
    expect(open.mock.calls).toEqual([["https://a.test/", ...NEW_TAB]]);
  });
});
