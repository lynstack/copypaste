import { EditorSelection } from "@codemirror/state";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { delimiterCell, formatted, keepTablesFormatted } from "./table-format.ts";
import { tablesIn } from "./table-rows.ts";
import { shown, tableState } from "../test/tables.ts";

/** `text`, its one table written as `formatted` says, the caret where it then is. */
function format(text: string) {
  const state = tableState(text);
  const table = defined(tablesIn(state, 0, state.doc.length)[0]);
  const after = state.update({ changes: formatted(state, table) }).state;
  return text.includes("¦") ? shown(after) : after.doc.toString();
}

describe("formatted", () => {
  it.each([
    [
      "pads each cell to its column's width, one space each side",
      "|a|bbbbb|\n|-|-|\n|cccc|d|",
      "| a    | bbbbb |\n| ---- | ----- |\n| cccc | d     |",
    ],
    [
      "writes no column narrower than three dashes",
      "| a | b |\n| - | - |",
      "| a   | b   |\n| --- | --- |",
    ],
    [
      "takes the padding a column no longer needs",
      "| a      |   b |\n| ------ | --- |",
      "| a   | b   |\n| --- | --- |",
    ],
    [
      "keeps each column's alignment in its dashes",
      "| a | b | c | d |\n|:-|-:|:-:|-|\n| wider | wider | wider | wider |",
      "| a     | b     | c     | d     |\n| :---- | ----: | :---: | ----- |\n| wider | wider | wider | wider |",
    ],
    [
      "gives a cell of spaces its column's width, and one with nothing in it",
      "| a | b |\n| - | - |\n| ||",
      "| a   | b   |\n| --- | --- |\n|     |     |",
    ],
    [
      "gives a row the pipes it lacks at its ends",
      "a | b\n:- | -\nc | d",
      "| a   | b   |\n| :-- | --- |\n| c   | d   |",
    ],
    [
      "gives a row of three cells the pipes it lacks at its ends",
      "a | b | c\n:- | - | -\nd | e | f",
      "| a   | b   | c   |\n| :-- | --- | --- |\n| d   | e   | f   |",
    ],
    [
      "gives a row the cells it lacks, and keeps those past the header's",
      "| a | b |\n| - | - |\n| c |\n| d | e | f |",
      "| a   | b   |\n| --- | --- |\n| c   |     |\n| d   | e   | f   |",
    ],
    [
      "counts an escaped pipe as a cell's text",
      "| a \\| b | c |\n| - | - |",
      "| a \\| b | c   |\n| ------ | --- |",
    ],
    [
      "keeps the markup of the quote a table is in",
      "> | a |\n> | - |\n> | bbbb |",
      "> | a    |\n> | ---- |\n> | bbbb |",
    ],
  ])("%s", (_, text, written) => {
    expect(format(text)).toBe(written);
  });

  it("changes nothing of a table already formatted", () => {
    const state = tableState("| a   | b   |\n| :-- | --: |\n| c   |     |");
    expect(formatted(state, defined(tablesIn(state, 0, 0)[0]))).toEqual([]);
  });

  it.each([
    ["at the end of its cell's text", "|a¦|b|\n|-|-|", "| a¦   | b   |\n| --- | --- |"],
    ["after its cell's first character", "|a¦c|b|\n|-|-|", "| a¦c  | b   |\n| --- | --- |"],
    ["in an empty cell", "| ¦| b |\n| - | - |", "| ¦    | b   |\n| --- | --- |"],
    [
      "in a cell that loses padding",
      "| a | b¦       |\n| - | - |",
      "| a   | b¦   |\n| --- | --- |",
    ],
  ])("keeps a caret %s", (_, text, written) => {
    expect(format(text)).toBe(written);
  });
});

describe("delimiterCell", () => {
  it.each([
    [null, 3, "---"],
    ["left", 4, ":---"],
    ["right", 4, "---:"],
    ["center", 5, ":---:"],
  ] as const)("writes %s at width %i as %s", (align, width, text) => {
    expect(delimiterCell(align, width)).toBe(text);
  });
});

describe("keepTablesFormatted", () => {
  const TABLE = "| a   | b   |\n| --- | --- |\n| c   | d   |";

  /** `text` after `insert` replaces its selection, as `userEvent` says. */
  function edited(text: string, insert: string, userEvent?: string) {
    const state = tableState(text, keepTablesFormatted);
    const { from, to } = state.selection.main;
    return shown(
      state.update({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
        userEvent,
      }).state,
    );
  }

  it.each([
    ["typing", "input.type"],
    ["a paste", "input.paste"],
    ["a drop", "move.drop"],
  ])("formats the table %s in a cell widens", (_, userEvent) => {
    expect(edited(TABLE.replace("c ", "c¦ "), "ccc", userEvent)).toBe(
      "| a    | b   |\n| ---- | --- |\n| cccc¦ | d   |",
    );
  });

  it("formats the table a deletion in a cell narrows", () => {
    expect(edited("| a    | b   |\n| ---- | --- |\n| c«ccc» | d   |", "", "delete.selection")).toBe(
      `| a   | b   |\n| --- | --- |\n| c¦   | d   |`,
    );
  });

  it.each([
    ["another device's edit", undefined],
    ["an undo", "undo"],
    ["a composition, whose text a change beside it would break", "input.type.compose"],
  ])("leaves the table as %s wrote it", (_, userEvent) => {
    expect(edited(TABLE.replace("c ", "c¦ "), "ccc", userEvent)).toBe(
      "| a   | b   |\n| --- | --- |\n| cccc¦   | d   |",
    );
  });

  it("keeps a caret left at the start of a cell's text there, past the space written before it", () => {
    expect(edited("|«x»a|b|\n|-|-|", "", "delete.selection")).toBe("| ¦a   | b   |\n| --- | --- |");
    expect(edited("|a|«x»|\n|-|-|", "", "delete.selection")).toBe("| a   | ¦    |\n| --- | --- |");
  });

  it.each([
    ["at its very start", "¦a | b\n:- | -", "x", "| x¦a  | b   |\n| :-- | --- |"],
    [
      "at its very end",
      "| a | b |\n| - | - |\n| c | d¦",
      "x",
      "| a   | b   |\n| --- | --- |\n| c   | dx¦  |",
    ],
  ])("formats a table edited %s", (_, text, insert, after) => {
    expect(edited(text, insert, "input.type")).toBe(after);
  });

  it.each([
    ["start", "| a |\n¦| - |\n| b |", "| a |\n ¦| - |\n| b |"],
    ["end", "| a |\n| - |¦\n| b |", "| a |\n| - | ¦\n| b |"],
  ])("leaves a table alone while the %s of its delimiter row is typed", (_, text, after) => {
    expect(edited(text, " ", "input.type")).toBe(after);
  });

  it("leaves a selection beside the caret an edit formats a table at as it is", () => {
    const state = tableState("«xy»\n\n| a¦ | b |\n| - | - |", keepTablesFormatted);
    const typed = state.update({
      changes: { from: 7, insert: "c" },
      selection: EditorSelection.create([EditorSelection.range(0, 2), EditorSelection.cursor(8)]),
      userEvent: "input.type",
    });
    expect(shown(typed.state)).toBe("«xy»\n\n| ac¦  | b   |\n| --- | --- |");
  });

  it("leaves a caret outside the table an edit formats where it is", () => {
    const state = tableState("x¦\n\n| a¦ | b |\n| - | - |", keepTablesFormatted);
    const typed = state.update({
      ...state.changeByRange((range) => ({
        changes: { from: range.head, insert: "y" },
        range: EditorSelection.cursor(range.head + 1),
      })),
      userEvent: "input.type",
    });
    expect(shown(typed.state)).toBe("xy¦\n\n| ay¦  | b   |\n| --- | --- |");
  });

  it("leaves a table alone while its delimiter row is typed", () => {
    expect(edited("| a | b |\n| - | -¦ |\n| c | d |", "-", "input.type")).toBe(
      "| a | b |\n| - | --¦ |\n| c | d |",
    );
  });

  it("formats only the table edited, and nothing where text is edited beside a table", () => {
    const other = "| x | y |\n| - | - |";
    expect(edited(`${other}\n\n${TABLE.replace("c ", "c¦ ")}`, "ccc", "input.type")).toBe(
      `${other}\n\n| a    | b   |\n| ---- | --- |\n| cccc¦ | d   |`,
    );
    expect(edited(`te¦xt\n\n${other}`, "s", "input.type")).toBe(`tes¦xt\n\n${other}`);
  });

  it("leaves a table an edit runs out of, past its end, as the edit wrote it", () => {
    expect(edited("| a | «b |\n| - | - |\n\ntext»", "x |\n| - | - |", "input.paste")).toBe(
      "| a | x |\n| - | - |¦",
    );
  });

  it("leaves text typed into a table by an edit that starts outside it as typed", () => {
    expect(edited(`«text\n\n| a |»\n| - |`, "| b |", "input.paste")).toBe("| b |¦\n| - |");
  });
});
