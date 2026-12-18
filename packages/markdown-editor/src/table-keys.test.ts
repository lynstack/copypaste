import { EditorState, StateEffect, type Transaction } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { markdownKeys } from "./markdown-keys.ts";
import {
  breakInCell,
  cellBelow,
  deleteTableAbove,
  keepPipe,
  nextCell,
  previousCell,
  selectCell,
} from "./table-keys.ts";
import { selectedTable } from "./table-selection.ts";
import { ran } from "../test/commands.ts";
import { runInTable } from "../test/tables.ts";

const readOnly = EditorState.readOnly.of(true);
const HEAD = "| a   | b   |\n| --- | --- |";

describe("nextCell", () => {
  it.each([
    ["the next cell's text", `| a¦   | bb  |\n| --- | --- |`, `| a   | «bb»  |\n| --- | --- |`],
    [
      "the next row's first text, past a row's last cell",
      `| a   | b¦   |\n| --- | --- |\n| c   | d   |`,
      `${HEAD}\n| «c»   | d   |`,
    ],
    ["an empty cell's one place", `| a¦   |     |\n| --- | --- |`, `| a   | ¦    |\n| --- | --- |`],
    [
      "the next cell's text from a selection in a cell",
      `| «a»   | b   |\n| --- | --- |`,
      `| a   | «b»   |\n| --- | --- |`,
    ],
  ])("selects %s", (_, text, after) => {
    expect(runInTable(nextCell, text)).toBe(after);
  });

  it("moves as a selection made by a key does, into view", () => {
    for (const command of [nextCell, previousCell, cellBelow, selectCell]) {
      const { transactions } = ran(command, `| a | b¦ |\n| - | - |\n| c | d |`, [], "¦");
      expect(transactions.map((tr) => [tr.isUserEvent("select"), tr.docChanged])).toEqual([
        [true, false],
      ]);
      const scrolls = command !== selectCell;
      expect(transactions.map((tr) => tr.scrollIntoView)).toEqual([scrolls]);
    }
  });

  it("adds a row as typing does, into view", () => {
    for (const command of [nextCell, cellBelow]) {
      const { transactions } = ran(command, `| a | b¦ |\n| - | - |`, [], "¦");
      expect(
        transactions.map((tr) => [tr.isUserEvent("input"), tr.scrollIntoView, tr.docChanged]),
      ).toEqual([[true, true, true]]);
    }
  });

  it("adds a row past the last cell, the caret in its first cell", () => {
    expect(runInTable(nextCell, `${HEAD}\n| c   | d¦   |`)).toBe(
      `${HEAD}\n| c   | d   |\n| ¦    |     |`,
    );
    expect(runInTable(nextCell, `> | a | b¦ |\n> | - | - |`)).toBe(
      `> | a | b |\n> | - | - |\n> | ¦    |     |`,
    );
  });

  it("adds a row whatever keeps a table's cells and text, which would escape its pipes", () => {
    expect(runInTable(nextCell, `${HEAD.replace("b ", "b¦ ")}`, markdownKeys)).toBe(
      `${HEAD}\n| ¦    |     |`,
    );
  });

  it("adds no row to read-only text, keeping Tab", () => {
    expect(runInTable(nextCell, `${HEAD.replace("b ", "b¦ ")}`, readOnly)).toBe(
      HEAD.replace("b ", "b¦ "),
    );
  });

  it.each([
    ["outside a table", "plain¦"],
    ["on the delimiter row", "| a |\n| -¦ |"],
    ["with a selection across cells", "| «a | b» |\n| - | - |"],
  ])("leaves Tab alone %s", (_, text) => {
    expect(runInTable(nextCell, text)).toBeNull();
  });
});

describe("previousCell", () => {
  it.each([
    [
      "the text of the cell before",
      `| aa  | ¦b   |\n| --- | --- |`,
      `| «aa»  | b   |\n| --- | --- |`,
    ],
    [
      "the last text of the row before, from a row's first cell",
      `${HEAD}\n| ¦c   | d   |`,
      `| a   | «b»   |\n| --- | --- |\n| c   | d   |`,
    ],
    [
      "the last of three cells of the row before",
      `| a | b | c |\n| - | - | - |\n| ¦d | e | f |`,
      `| a | b | «c» |\n| - | - | - |\n| d | e | f |`,
    ],
  ])("selects %s", (_, text, after) => {
    expect(runInTable(previousCell, text)).toBe(after);
  });

  it("keeps Shift-Tab in the first cell, and leaves it alone outside a table", () => {
    expect(ran(previousCell, `| ¦a |\n| - |`, [], "¦")).toMatchObject({
      text: `| ¦a |\n| - |`,
      transactions: [],
    });
    expect(runInTable(previousCell, "plain¦")).toBeNull();
  });
});

describe("cellBelow", () => {
  it.each([
    [
      "to the end of the text of the cell below",
      `| a   | b¦   |\n| --- | --- |\n| c   | dd  |`,
      `${HEAD}\n| c   | dd¦  |`,
    ],
    [
      "to the row's last cell, below a cell past it",
      `${HEAD}\n| c | d | x¦ |\n| e | f |`,
      `${HEAD}\n| c | d | x |\n| e | f¦ |`,
    ],
    [
      "to a new row's cell of the same column, under the last row",
      `${HEAD}\n| c   | d¦   |`,
      `${HEAD}\n| c   | d   |\n|     | ¦    |`,
    ],
    [
      "to a new row's first cell, under the header with no row",
      `| a¦   | b   |\n| --- | --- |`,
      `${HEAD}\n| ¦    |     |`,
    ],
    [
      "to a first row's first cell from the delimiter row, where a table is typed",
      `| a | b |\n| - | - |¦`,
      `| a | b |\n| - | - |\n| ¦    |     |`,
    ],
  ])("goes %s", (_, text, after) => {
    expect(runInTable(cellBelow, text)).toBe(after);
  });

  it.each([
    ["under the last row", `${HEAD}\n| c¦   | d   |`],
    ["from the delimiter row", `| a |\n| - |¦`],
  ])("adds no row to read-only text %s", (_, text) => {
    expect(ran(cellBelow, text, readOnly, "¦").transactions.map((tr) => tr.docChanged)).toEqual([]);
  });

  it("keeps Enter in read-only text's cells, and passes it on its delimiter row", () => {
    expect(runInTable(cellBelow, `${HEAD}\n| c¦   | d   |`, readOnly)).toBe(
      `${HEAD}\n| c¦   | d   |`,
    );
    expect(runInTable(cellBelow, `| a |\n| - |¦`, readOnly)).toBeNull();
  });

  it.each([
    ["outside a table", "plain¦"],
    [
      "on the delimiter row of a table with rows, which the caret only reaches by an edit",
      "| a |\n| -¦ |\n| b |",
    ],
    ["with a selection on the delimiter row", "| a |\n| «-» |"],
  ])("leaves Enter alone %s", (_, text) => {
    expect(runInTable(cellBelow, text)).toBeNull();
  });
});

describe("breakInCell", () => {
  it("writes a line break as a cell holds one, over the selection", () => {
    expect(runInTable(breakInCell, "| a¦b |\n| - |")).toBe("| a<br>¦b |\n| - |");
    expect(runInTable(breakInCell, "| a«x»b |\n| - |")).toBe("| a<br>¦b |\n| - |");
  });

  it("writes as typing does, and nothing in read-only text", () => {
    const { transactions } = ran(breakInCell, "| a¦b |\n| - |", [], "¦");
    expect(transactions.map((tr) => tr.isUserEvent("input"))).toEqual([true]);
    expect(runInTable(breakInCell, "| a¦b |\n| - |", readOnly)).toBe("| a¦b |\n| - |");
  });

  it("leaves Shift-Enter alone outside a table", () => {
    expect(runInTable(breakInCell, "plain¦")).toBeNull();
  });
});

describe("selectCell", () => {
  it("selects the text of the caret's cell, and passes outside a table", () => {
    expect(runInTable(selectCell, "| a  b¦   | c |\n| - | - |")).toBe(
      "| «a  b»   | c |\n| - | - |",
    );
    expect(runInTable(selectCell, "plain¦")).toBeNull();
  });
});

describe("keepPipe", () => {
  it.each([
    ["Backspace at the start of a cell's text", false, "| a | ¦b |\n| - | - |"],
    ["Delete at the end of a cell's text", true, "| a¦ | b |\n| - | - |"],
    ["Backspace in an empty cell", false, "| a | ¦  |\n| - | - |"],
    ["Delete in an empty cell", true, "| a | ¦  |\n| - | - |"],
  ])("keeps %s from changing anything", (_, forward, text) => {
    expect(ran(keepPipe(forward), text, [], "¦")).toMatchObject({ text, transactions: [] });
  });

  it.each([
    ["Backspace inside a cell's text", false, "| a | b¦c |\n| - | - |"],
    ["Backspace at the end of a cell's text", false, "| a | bc¦ |\n| - | - |"],
    ["Delete at the start of a cell's text", true, "| a | ¦bc |\n| - | - |"],
    ["Backspace with a selection", false, "| a | «b» |\n| - | - |"],
    ["Backspace outside a table", false, "¦plain"],
    ["Backspace in read-only text", false, "| a | ¦b |\n| - | - |"],
  ])("leaves %s alone", (_, forward, text) => {
    const extensions = _.includes("read-only") ? readOnly : [];
    expect(runInTable(keepPipe(forward), text, extensions)).toBeNull();
  });
});

describe("deleteTableAbove", () => {
  const TABLE = "| a |\n| - |\n| b |";

  it("selects the table above the caret's line, whole, then deletes it with its line", () => {
    const first = ran(deleteTableAbove, `text\n\n${TABLE}\n¦after`, selectedTable, "¦");
    expect(first.text).toBe(`text\n\n${TABLE}\n¦after`);
    const [selecting] = first.transactions;
    expect(selecting?.state.field(selectedTable)).toBe(6);
    let state = selecting?.state;
    deleteTableAbove({
      state,
      dispatch: (tr: { state: EditorState }) => void (state = tr.state),
    } as never);
    expect(state?.doc.toString()).toBe("text\n\nafter");
    expect(state?.selection.main.head).toBe(6);
    expect(state?.field(selectedTable)).toBeNull();
    expect(selecting?.docChanged).toBe(false);
  });

  it("deletes as a deletion does, into view", () => {
    const state = selectedAbove(`| a |\n| - |\n¦x`);
    const deleting: Transaction[] = [];
    deleteTableAbove({ state, dispatch: (tr: Transaction) => void deleting.push(tr) } as never);
    expect(deleting.map((tr) => [tr.isUserEvent("delete"), tr.scrollIntoView])).toEqual([
      [true, true],
    ]);
  });

  it("selects a table with no row under its delimiter row, and one in a quote from its line's start", () => {
    const head = ran(deleteTableAbove, `| a |\n| - |\n¦`, selectedTable, "¦");
    expect(head.transactions[0]?.state.field(selectedTable)).toBe(0);
    const quoted = ran(deleteTableAbove, `> | a |\n> | - |\n¦`, selectedTable, "¦");
    expect(quoted.transactions[0]?.state.field(selectedTable)).toBe(2);
  });

  it.each([
    ["past the line's start", `${TABLE}\na¦fter`],
    ["with a selection", `${TABLE}\n«af»ter`],
    ["two lines under a table", `${TABLE}\n\n¦after`],
    ["on the text's first line", "¦after"],
    ["in a table's own row", `| a |\n| - |\n¦| b |`],
  ])("leaves Backspace alone %s", (_, text) => {
    expect(runInTable(deleteTableAbove, text, selectedTable)).toBeNull();
  });

  it("leaves Backspace alone in read-only text", () => {
    expect(runInTable(deleteTableAbove, `${TABLE}\n¦after`, [selectedTable, readOnly])).toBeNull();
  });
});

/** A state of `text` with the table above its caret selected. */
function selectedAbove(text: string) {
  const { transactions } = ran(deleteTableAbove, text, selectedTable, "¦");
  const [selecting] = transactions;
  if (!selecting) throw new Error("No table was selected");
  return selecting.state;
}

describe("selectedTable", () => {
  it("selects no table to begin with, and keeps the one selected through another effect", () => {
    expect(EditorState.create({ extensions: selectedTable }).field(selectedTable)).toBeNull();
    const other = StateEffect.define<number>();
    const selected = selectedAbove("| a |\n| - |\n¦");
    expect(selected.update({ effects: other.of(5) }).state.field(selectedTable)).toBe(0);
  });

  it.each([
    ["an edit", { changes: { from: 0, insert: "x" } }],
    ["a move of the caret", { selection: { anchor: 0 } }],
  ])("selects none after %s", (_, spec) => {
    const { transactions } = ran(deleteTableAbove, "| a |\n| - |\n¦", selectedTable, "¦");
    const selected = transactions[0]?.state;
    expect(selected?.field(selectedTable)).toBe(0);
    expect(selected?.update(spec).state.field(selectedTable)).toBeNull();
    expect(selected?.update({}).state.field(selectedTable)).toBe(0);
  });
});
