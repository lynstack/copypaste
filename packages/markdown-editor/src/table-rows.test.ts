import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { alignsOf, cellAt, contentOf, selectedCell, tablesIn } from "./table-rows.ts";
import { tableState } from "../test/tables.ts";

const TABLE = "| a | bb |\n| :- | -: |\n| one |  |\nc | d";

/** The text of each cell of each row of the one table in `text`, and of its delimiter row. */
function read(text: string) {
  const state = tableState(text);
  const [table, ...more] = tablesIn(state, 0, state.doc.length);
  expect(more).toEqual([]);
  const { rows, divider, dividerFrom, aligns, columns } = defined(table);
  return {
    cells: rows.map((row) => row.cells.map((cell) => state.sliceDoc(cell.from, cell.to))),
    rows: rows.map((row) => state.sliceDoc(row.from, row.to)),
    divider: state.sliceDoc(dividerFrom, divider.to),
    aligns,
    columns,
  };
}

describe("tablesIn", () => {
  it("reads a table's rows, their cells with the spaces that pad them, and its columns", () => {
    expect(read(TABLE)).toEqual({
      cells: [
        [" a ", " bb "],
        [" one ", "  "],
        ["c ", " d"],
      ],
      rows: ["| a | bb |", "| one |  |", "c | d"],
      divider: "| :- | -: |",
      aligns: ["left", "right"],
      columns: 2,
    });
  });

  it("reads a row to its last character that is no space, and a cell with nothing in it", () => {
    expect(read("| a | b |\n| - | - |\n|| x |  ")).toMatchObject({
      cells: [
        [" a ", " b "],
        ["", " x "],
      ],
      rows: ["| a | b |", "|| x |"],
    });
  });

  it("reads a table in a quote and in a list item from after their markup", () => {
    expect(read("> | a |\n> | - |\n> | b |")).toMatchObject({
      rows: ["| a |", "| b |"],
      divider: "| - |",
    });
    expect(read("- | a |\n  | - |\n  | b |")).toMatchObject({
      rows: ["| a |", "| b |"],
      divider: "| - |",
    });
  });

  it.each([
    ["before it", 0, 3, 0],
    ["one short of its start", 0, 5, 0],
    ["touching its start", 0, 6, 1],
    ["inside it", 10, 10, 1],
    ["touching its end", 6 + TABLE.length, 99, 1],
    ["after it", 6 + TABLE.length + 1, 99, 0],
  ])("finds the tables a range overlaps or touches: %s", (_, from, to, count) => {
    const state = tableState(`text\n\n${TABLE}\n\nmore text after it`);
    expect(tablesIn(state, from, Math.min(to, state.doc.length))).toHaveLength(count);
  });

  it("reads a table in a numbered list's item", () => {
    expect(read("1. | a |\n   | - |\n   | b |")).toMatchObject({ rows: ["| a |", "| b |"] });
  });

  it("reads no table in code", () => {
    const state = tableState("```\n| a |\n| - |\n```");
    expect(tablesIn(state, 0, state.doc.length)).toEqual([]);
  });
});

describe("alignsOf", () => {
  it.each([
    ["| - | :- | -: | :-: |", [null, "left", "right", "center"]],
    ["--- | :---:", [null, "center"]],
    ["  | :- |  ", ["left"]],
    ["| x | - |", [null, null]],
  ])("reads %s", (text, aligns) => {
    expect(alignsOf(text)).toEqual(aligns);
  });
});

describe("contentOf", () => {
  it.each([
    ["a cell's text without its padding", "|  one two  |\n| - |", "one two"],
    ["nothing of a cell of spaces", "|     |\n| - |", ""],
  ])("is %s", (_, text, content) => {
    const state = tableState(text);
    const cell = defined(tablesIn(state, 0, 0)[0]?.rows[0]?.cells[0]);
    const { from, to } = contentOf(state, cell);
    expect(state.sliceDoc(from, to)).toBe(content);
  });

  it("places an empty cell's caret after its first space, or where the cell is with none", () => {
    const spaces = tableState("|     |\n| - |");
    expect(contentOf(spaces, { from: 1, to: 6 })).toEqual({ from: 2, to: 2 });
    expect(contentOf(spaces, { from: 1, to: 1 })).toEqual({ from: 1, to: 1 });
  });
});

describe("cellAt", () => {
  it.each([
    ["-1 at a row's edge, before its first pipe", "¦| a | b |\n| - | - |", -1],
    ["the cell a pipe opens, right after the pipe", "|¦ a | b |\n| - | - |", 0],
    ["the cell a pipe closes, right before the pipe", "| a ¦| b |\n| - | - |", 0],
    ["-1 past a row's last pipe", "| a | b |¦\n| - | - |", -1],
  ])("is %s", (_, text, cell) => {
    const state = tableState(text);
    expect(cellAt(state, state.selection.main.head)).toMatchObject({ index: 0, cell });
  });

  it("names the row and the cell a position is in, each end of the cell included", () => {
    const state = tableState(TABLE);
    const found = (pos: number) => {
      const at = defined(cellAt(state, pos) ?? undefined);
      return [at.index, at.cell];
    };
    expect(found(1)).toEqual([0, 0]);
    expect(found(4)).toEqual([0, 0]);
    expect(found(5)).toEqual([0, 1]);
    expect(found(TABLE.indexOf("one"))).toEqual([1, 0]);
    expect(found(TABLE.length)).toEqual([2, 1]);
  });

  it("names no row on the delimiter row, and nothing outside a table", () => {
    const state = tableState(`${TABLE}\n\ntext`);
    expect(cellAt(state, TABLE.indexOf(":-"))).toMatchObject({ row: null, index: -1, cell: -1 });
    expect(cellAt(state, state.doc.length)).toBeNull();
  });

  it("names nothing on the lines right before and right after a table", () => {
    const state = tableState(`x\n${TABLE}\ny`);
    expect(cellAt(state, 1)).toBeNull();
    expect(cellAt(state, 2 + TABLE.length + 1)).toBeNull();
    expect(cellAt(state, 2 + TABLE.length)).toMatchObject({ index: 2, cell: 1 });
  });
});

describe("selectedCell", () => {
  it.each([
    ["a caret in a cell", "| a¦ | b |\n| - | - |", 0],
    ["a selection within a cell", "| a | «b» |\n| - | - |", 1],
  ])("is the cell of %s", (_, text, cell) => {
    expect(selectedCell(tableState(text))).toMatchObject({ index: 0, cell });
  });

  it("is the cell of a selection from one end of the cell to the other", () => {
    expect(selectedCell(tableState("|« a »| b |\n| - | - |"))).toMatchObject({ cell: 0 });
    const state = tableState("| a | b |\n| - | - |");
    const backward = state.update({ selection: { anchor: 4, head: 1 } }).state;
    expect(selectedCell(backward)).toMatchObject({ cell: 0 });
    const across = state.update({ selection: { anchor: 5, head: 4 } }).state;
    expect(selectedCell(across)).toBeNull();
    const before = state.update({ selection: { anchor: 0, head: 2 } }).state;
    expect(selectedCell(before)).toBeNull();
  });

  it.each([
    ["outside a table", "te¦xt"],
    ["on the delimiter row", "| a |\n| -¦ |"],
    ["across cells", "| «a | b» |\n| - | - |"],
    ["with several selections", "| a¦ | b¦ |\n| - | - |"],
  ])("is null %s", (_, text) => {
    expect(selectedCell(tableState(text))).toBeNull();
  });
});
