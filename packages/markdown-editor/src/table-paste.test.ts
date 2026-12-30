// @vitest-environment jsdom
import { StateEffect } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { markdownKeys } from "./markdown-keys.ts";
import { paste } from "../test/commands.ts";
import { editorOf } from "../test/editor.ts";
import { shown, tableState } from "../test/tables.ts";

const row = (...cells: string[]) => `| ${cells.join(" | ")} |`;
const HEAD = "| a   | b   | c   |\n| --- | --- | --- |";
/** A table of three columns under `HEAD`, its rows the lines given. */
const table = (...rows: string[]) => [HEAD, ...rows].join("\n");
const CARET = table("| ¦1  | 2   | 3   |", "| 4   | 5   | 6   |");

// Each case is what Obsidian 1.16.2 gave for it, but those marked "ours".
describe("cells pasted at a caret", () => {
  it.each([
    [
      "go each in a cell, in place of its text",
      "A\tB\nC\tD",
      table("| A   | B   | 3   |", "| C   | D¦   | 6   |"),
    ],
    [
      "leave a line break at their end out",
      "A\tB\n",
      table("| A   | B¦   | 3   |", "| 4   | 5   | 6   |"),
    ],
    [
      "empty a cell with a value of none",
      "A\t\tC",
      table("| A   |     | C¦   |", "| 4   | 5   | 6   |"),
    ],
    [
      "escape a pipe",
      "A|x\tB",
      table("| A\\|x | B¦   | 3   |", "| 4    | 5   | 6   |").replace(
        HEAD,
        "| a    | b   | c   |\n| ---- | --- | --- |",
      ),
    ],
    [
      "write a value's line break as a cell holds one",
      '"A\nx"\tB',
      table("| A<br>x | B¦   | 3   |", "| 4      | 5   | 6   |").replace(
        HEAD,
        "| a      | b   | c   |\n| ------ | --- | --- |",
      ),
    ],
    [
      "come from a Markdown table without its delimiter row",
      "| A | B |\n| - | :-: |\n| C | D |",
      table("| A   | B   | 3   |", "| C   | D¦   | 6   |"),
    ],
    [
      "come from a Markdown table with no pipe at its lines' ends",
      "A | B\n- | -\nC | D",
      table("| A   | B   | 3   |", "| C   | D¦   | 6   |"),
    ],
    [
      "come from a Markdown table's row",
      "| A | B |",
      table("| A   | B¦   | 3   |", "| 4   | 5   | 6   |"),
    ],
    [
      "come from a Markdown table indented, its dashes as wide as its columns",
      "  | A   | B   |  \n  | :-- | --- |\n  | C   | D   |",
      table("| A   | B   | 3   |", "| C   | D¦   | 6   |"),
    ],
    // Ours: Obsidian takes any quotes around a value off.
    [
      "keep quotes a value needs none of",
      '"A"\tB',
      table('| "A" | B¦   | 3   |', "| 4   | 5   | 6   |"),
    ],
    ["read a quote in quotes", '"A""x"\tB', table('| A"x | B¦   | 3   |', "| 4   | 5   | 6   |")],
    [
      "keep a row shorter than the others, its cells empty",
      "A\tB\nC",
      table("| A   | B   | 3   |", "| C   | ¦    | 6   |"),
    ],
  ])("%s", (_case, pasted, after) => {
    expect(paste(CARET, pasted, markdownKeys, "¦")).toBe(after);
  });

  it("leave out the spaces around a value", () => {
    expect(paste("| ¦a | b |\n| - | - |", " A \t B ", markdownKeys, "¦")).toBe(
      "| A   | B¦   |\n| --- | --- |",
    );
  });

  it("go from the caret's row and column on, however many they are", () => {
    const three = "A\tB\tC\nD\tE\tF\nG\tH\tI";
    expect(paste("| a | b |\n| - | - |\n| 1 | ¦2 |", three, markdownKeys, "¦")).toBe(
      [
        "| a   | b   |     |     |",
        "| --- | --- | --- | --- |",
        "| 1   | A   | B   | C   |",
        "|     | D   | E   | F   |",
        "|     | G   | H   | I¦   |",
      ].join("\n"),
    );
  });

  it("add the rows and the columns the table lacks", () => {
    const before = "| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | ¦4 |";
    expect(paste(before, "A\tB\nC\tD", markdownKeys, "¦")).toBe(
      [
        "| a   | b   |     |",
        "| --- | --- | --- |",
        "| 1   | 2   |     |",
        "| 3   | A   | B   |",
        "|     | C   | D¦   |",
      ].join("\n"),
    );
  });

  it("go in the header too, the delimiter row left as it is", () => {
    expect(paste("| ¦a | b |\n| :- | - |\n| 1 | 2 |", "A\tB\nC\tD", markdownKeys, "¦")).toBe(
      "| A   | B   |\n| :-- | --- |\n| C   | D¦   |",
    );
  });

  it("keep the cells of a row longer than the header", () => {
    expect(paste("| ¦a |\n| - |\n| 1 | 2 |", "A\nB\tC", markdownKeys, "¦")).toBe(
      "| A   |     |\n| --- | --- |\n| B   | C¦   |",
    );
    expect(paste("| ¦a |\n| - |\n| 1 | 2 | 3 |", "A\tB", markdownKeys, "¦")).toBe(
      "| A   | B¦   |     |\n| --- | --- | --- |\n| 1   | 2   | 3   |",
    );
  });

  it("keep the markup of the quote or the item their table is in", () => {
    expect(paste("> | ¦a |\n> | - |", "A\tB\nC\tD", markdownKeys, "¦")).toBe(
      "> | A   | B   |\n> | --- | --- |\n> | C   | D¦   |",
    );
    expect(paste("- | ¦a |\n  | - |", "A\nB\tC", markdownKeys, "¦")).toBe(
      "- | A   |     |\n  | --- | --- |\n  | B   | C¦   |",
    );
  });
});

describe("a paste over a selection across cells", () => {
  const over = (from: number, to: number) => {
    const cells = ["1", "2", "3", "4", "5", "6"];
    const [first, last] = [cells[from], cells[to]];
    const marks = cells.map((cell) =>
      cell === first ? `«${cell}` : cell === last ? `${cell}»` : cell,
    );
    return [
      row("a", "b", "c"),
      row("-", "-", "-"),
      row(...marks.slice(0, 3)),
      row(...marks.slice(3)),
    ].join("\n");
  };

  it.each([
    [
      "fills the block between its ends with one value",
      0,
      4,
      "x",
      "| x   | x   | 3   |",
      "| x   | x¦   | 6   |",
    ],
    ["fills cells of one row", 1, 2, "x", "| 1   | x   | x¦   |", "| 4   | 5   | 6   |"],
    ["fills cells of one column", 0, 3, "x", "| x   | 2   | 3   |", "| x¦   | 5   | 6   |"],
    ["repeats a row down the block", 0, 3, "A\tB", "| A   | B   | 3   |", "| A   | B¦   | 6   |"],
    [
      "repeats lines across the block, each a row",
      0,
      4,
      "x\ny",
      "| x   | x   | 3   |",
      "| y   | y¦   | 6   |",
    ],
    [
      "pastes once what the block doesn't hold a whole number of times",
      0,
      5,
      "A\tB\nC\tD",
      "| A   | B   | 3   |",
      "| C   | D¦   | 6   |",
    ],
    [
      "goes past the block with what it doesn't hold",
      0,
      1,
      "A\tB\nC\tD",
      "| A   | B   | 3   |",
      "| C   | D¦   | 6   |",
    ],
    [
      "takes the block of a selection that ends in a column before its start",
      1,
      3,
      "x",
      "| x   | x   | 3   |",
      "| x   | x¦   | 6   |",
    ],
  ])("%s", (_case, from, to, pasted, first, second) => {
    expect(paste(over(from, to), pasted, markdownKeys, "¦")).toBe(table(first, second));
  });

  it("is text in a cell where the selection is in that one", () => {
    expect(paste("| «ab»c |\n| - |", "x", markdownKeys, "¦")).toBe("| x¦c  |\n| --- |");
    expect(paste("| «ab»c |\n| - |", "x\ty", markdownKeys, "¦")).toBe(
      "| x   | y¦   |\n| --- | --- |",
    );
  });
});

describe("a paste that is no cells", () => {
  it.each([
    ["one value", "x", "| ¦a |\n| - |", "| x¦a  |\n| --- |"],
    [
      "one cell of a Markdown table, as text",
      "| x |",
      "| ¦a |\n| - |",
      "| \\| x \\|¦a |\n| -------- |",
    ],
    ["lines of text", "x\ny", "| ¦a |\n| - |", "| x y¦a |\n| ---- |"],
    ["lines not all a table's", "| x |\ny", "| ¦a |\n| - |", "| \\| x \\| y¦a |\n| ---------- |"],
    ["cells outside a table", "A\tB", "x¦\n\n| a |\n| - |", "xA\tB¦\n\n| a |\n| - |"],
    ["cells on the delimiter row", "A\tB", "| a |\n| -¦ |", "| a |\n| -A\tB¦ |"],
  ])("goes in as text: %s", (_case, pasted, before, after) => {
    expect(paste(before, pasted, markdownKeys, "¦")).toBe(after);
  });

  it.each([
    ["from a table into the text after it", "| «a |\n| - |\nb»c"],
    ["from one table into another", "| «a |\n| - |\n\n| b» |\n| - |"],
  ])("leaves the cells it doesn't reach over a selection %s", (_case, before) => {
    expect(paste(before, "x\ty", markdownKeys, "¦")).toContain("x\ty¦");
  });

  // Each looks like a Markdown table but for one thing.
  it.each([
    ["a line over dashes", "x\n-"],
    ["dashes of fewer columns", "x | y\n-"],
    ["dashes in one column alone", "x | y\n- | z"],
    ["dashes before other text", "x | y\n- | -z"],
    ["dashes after other text", "x | y\n- | z-"],
    ["a row with text before it", "z | x | y |"],
    ["a row with text after it", "| x | y | z"],
  ])("goes in one cell, as text: %s", (_case, pasted) => {
    const cell = pasted.replaceAll("|", "\\|").replace("\n", " ");
    expect(paste("| ¦a |\n| - |", pasted, markdownKeys, "¦").split("\n")[0]).toBe(`| ${cell}¦a |`);
  });

  it("goes where it is put, not at the caret, when it replaces something else", () => {
    const state = tableState("| a | ¦b |\n| - | - |", markdownKeys);
    const at = (from: number, to: number) =>
      state
        .update({ changes: { from, to, insert: "x\ty" }, userEvent: "input.paste" })
        .state.doc.line(1).text;
    expect(at(2, 2)).toBe("| x\tya | b   |");
    expect(at(6, 7)).toBe("| a   | x\ty |");
  });

  it("goes in at each of several carets", () => {
    expect(paste("| ¦a | ¦b |\n| - | - |", "x\ty", markdownKeys, "¦")).toBe(
      "| x\ty¦a | x\ty¦b |\n| ---- | ---- |",
    );
  });

  it("is typed text with a tab in it", () => {
    const state = tableState("| ¦a |\n| - |", markdownKeys);
    const typed = state.update(state.replaceSelection("x\ty"), { userEvent: "input.type" });
    expect(shown(typed.state)).toBe("| x\ty¦a |\n| ---- |");
  });
});

it("keeps the effects of the paste, and scrolls to the caret", () => {
  const effect = StateEffect.define<number>();
  const state = tableState("| ¦a |\n| - |", markdownKeys);
  const tr = state.update(state.replaceSelection("A\tB"), {
    effects: effect.of(7),
    userEvent: "input.paste",
  });
  expect(tr.effects.map((sent) => sent.value)).toEqual([7]);
  expect(tr.scrollIntoView).toBe(true);
  expect(tr.isUserEvent("input")).toBe(true);
});

describe("a column copied from a spreadsheet", () => {
  /** Pastes a column of A and B in the first cell, copied with `html`. */
  function pasteColumn(editor: ReturnType<typeof editorOf>, html: string) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    const data: Record<string, string> = { "text/plain": "A\nB", "text/html": html };
    Object.defineProperty(event, "clipboardData", {
      value: { files: [], types: Object.keys(data), getData: (type: string) => data[type] ?? "" },
    });
    editor.field().dispatchEvent(event);
  }
  const SHEET = "<table border='1'><tr><td>A</td></tr><tr><td>B</td></tr></table>";

  it("goes down the table's column, told from lines of text by the clipboard's HTML", () => {
    const editor = editorOf("| a |\n| - |\n| 1 |");
    editor.caretAt(2);
    pasteColumn(editor, SHEET);
    expect(editor.text()).toBe("| A   |\n| --- |\n| B   |");
  });

  it("is not what is pasted next, from a page with no table", () => {
    const editor = editorOf("| a |\n| - |\n| 1 |");
    editor.caretAt(2);
    pasteColumn(editor, SHEET);
    editor.caretAt(2);
    pasteColumn(editor, "<p>A</p><p>B</p>");
    expect(editor.text()).toBe("| A BA |\n| ---- |\n| B    |");
  });
});
