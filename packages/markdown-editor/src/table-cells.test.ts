import { EditorSelection, StateEffect } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { caretInCells, keepCells } from "./table-cells.ts";
import { asCellText } from "./table-format.ts";
import { shown, tableState } from "../test/tables.ts";

const TABLE = "| a | b |\n| - | - |\n| one | two |";

describe("keepCells", () => {
  /** `text` after `insert` replaces its selection, as `userEvent` says. */
  function edited(text: string, insert: string, userEvent?: string) {
    const state = tableState(text, keepCells);
    const { from, to } = state.selection.main;
    return shown(state.update({ changes: { from, to, insert }, userEvent }).state);
  }

  it.each([
    [
      "deletes the text of the cells a selection crosses, keeping their pipes and lines",
      "| a | «b |\n| - | - |\n| o»ne | two |",
      "",
      "| a | ¦|\n| - | - |\n|ne | two |",
    ],
    [
      "types over a selection across cells in the first of them",
      "| «a | b» |\n| - | - |",
      "x",
      "| x¦| |\n| - | - |",
    ],
    [
      "keeps the line break under a table's last row, and the row with it",
      "| a |\n| - |\n| b |«\n»text",
      "",
      "| a |\n| - |\n| b |¦\ntext",
    ],
    [
      "takes the text before a table with the cells' a selection from there crosses",
      "te«xt\n| a» | b |\n| - | - |",
      "",
      "te¦\n| | b |\n| - | - |",
    ],
  ])("%s", (_, text, insert, after) => {
    expect(edited(text, insert, "delete.selection")).toBe(after);
  });

  it.each([
    ["a deletion of whole rows", "a\n\n«| a |\n| - |\n| b |»", "", "a\n\n¦"],
    ["a deletion of a table's last rows", "| a |\n| - |«\n| b |\n| c |»", "", "| a |\n| - |¦"],
    ["a deletion within a cell", "| «ab»c |\n| - |", "", "| ¦c |\n| - |"],
    ["an edit of the delimiter row", "| a |\n| «-» |", ":-:", "| a |\n| «:-:» |"],
  ])("lets %s through", (_, text, insert, after) => {
    expect(edited(text, insert, "delete.selection")).toBe(after);
  });

  it.each([
    [
      "a deletion from a cell's start to its end",
      "| «abc» | d |\n| - | - |",
      "",
      "| ¦ | d |\n| - | - |",
    ],
    [
      "a deletion of a whole row from the end of the line above",
      "| a |\n| - |\n| b |«\n| c |»",
      "",
      "| a |\n| - |\n| b |¦",
    ],
  ])("lets %s through as it came", (_, text, insert, after) => {
    expect(edited(text, insert, insert ? "input.paste" : "delete.selection")).toBe(after);
  });

  it.each([
    ["a row and part of the next", "| a |\n| - |\n«| b |\n| c»d |", "| a |\n| - |\n¦||\n|d |"],
    [
      "part of a row and the whole next",
      "| a |\n| - |\n| b«c |\n| d |»",
      "| a |\n| - |\n| b¦|\n||",
    ],
    ["a cell's text and the delimiter row", "| a«b |\n| - »|\n| c |", "| a¦|\n| - |\n| c |"],
  ])("keeps the lines of a deletion that cuts into a row: %s", (_, text, after) => {
    expect(edited(text, "", "delete.selection")).toBe(after);
  });

  it("puts the caret after text typed over a selection, each change in its place", () => {
    const state = tableState("| «a | b» | c |\n| - | - | - |", keepCells);
    const tr = state.update({
      changes: [
        { from: 2, to: 7, insert: "x|y" },
        { from: 10, insert: "\n" },
      ],
      userEvent: "input.paste",
      scrollIntoView: false,
    });
    expect(shown(tr.state)).toBe("| x\\|y¦| |  c |\n| - | - | - |");
    expect(tr.scrollIntoView).toBe(true);
    expect(tr.isUserEvent("input.paste")).toBe(true);
  });

  it("keeps the effects of a transaction it writes again", () => {
    const effect = StateEffect.define<number>();
    const state = tableState("| a¦ |\n| - |", keepCells);
    const tr = state.update({
      changes: { from: 3, insert: "|" },
      effects: effect.of(7),
      userEvent: "input.type",
    });
    expect(tr.effects.map((sent) => sent.value)).toEqual([7]);
  });

  it("deletes, of any selection, only text in cells and text outside the table, or whole rows", () => {
    const doc = "ab\n| c | dd |\n| - | - |\n| e |  |\nfg";
    const lines = doc.split("\n");
    const pipes = (text: string) => text.split("\n").map((line) => line.split("|").length - 1);
    for (let from = 0; from < doc.length; from++) {
      for (let to = from + 1; to <= doc.length; to++) {
        const state = tableState(doc, keepCells);
        const after = state
          .update({ changes: { from, to }, userEvent: "delete.selection" })
          .state.doc.toString();
        const plain = doc.slice(0, from) + doc.slice(to);
        if (after === plain) continue;
        // Kept back: every line is still there, with its pipes, and the delimiter row whole.
        const kept = `${from}-${to}: ${JSON.stringify(after)}`;
        expect(after.split("\n").length, kept).toBe(lines.length);
        expect(pipes(after), kept).toEqual(pipes(doc));
        expect(after.split("\n")[2], kept).toBe("| - | - |");
        // And nothing outside the selection changed.
        expect(after.startsWith(doc.slice(0, from)), kept).toBe(true);
        expect(after.endsWith(doc.slice(to)), kept).toBe(true);
      }
    }
  });

  it.each([
    ["within a cell", 5, 6],
    ["text before the table alone", 0, 2],
    ["the whole table", 3, 32],
    ["the table's last row with the line break before it", 24, 32],
    ["the header and its delimiter row", 3, 23],
    ["all of the text", 0, 35],
  ])("lets a deletion through as it is: %s", (_, from, to) => {
    const doc = "ab\n| c | dd |\n| - | - |\n| e |  |\nfg";
    const state = tableState(doc, keepCells);
    const tr = state.update({ changes: { from, to }, userEvent: "delete.selection" });
    expect(tr.state.doc.toString()).toBe(doc.slice(0, from) + doc.slice(to));
  });

  it.each([
    ["a line break before the table", 2, 3, 0],
    ["a line break after the table", 32, 33, 0],
    ["a pipe", 3, 4, 0],
    ["a cell's text with the pipe after it", 5, 8, 2],
    ["from text before the table into its first cell", 1, 6, 3],
    ["from a cell to the text after the table", 28, 34, 3],
  ])("keeps a table's lines and pipes from a deletion of %s", (_, from, to, deleted) => {
    const doc = "ab\n| c | dd |\n| - | - |\n| e |  |\nfg";
    const state = tableState(doc, keepCells);
    const tr = state.update({ changes: { from, to }, userEvent: "delete.selection" });
    expect(doc.length - tr.state.doc.length).toBe(deleted);
  });

  it("makes text typed or pasted in a row one line, its pipes escaped", () => {
    expect(edited("| a |¦\n| - |", "x\ny", "input.paste")).toBe("| a |x y¦\n| - |");
    expect(edited(TABLE.replace("two", "¦two"), "x\ny | z", "input.paste")).toBe(
      "| a | b |\n| - | - |\n| one | x y \\| z¦two |",
    );
    expect(edited(TABLE.replace("two", "¦two"), "|", "input.type")).toBe(
      "| a | b |\n| - | - |\n| one | \\|¦two |",
    );
  });

  it("leaves text typed outside a table, and another device's in one, as they came", () => {
    expect(edited(`te¦xt\n\n${TABLE}`, "a | b\n", "input.paste")).toBe(`te¦a | b\nxt\n\n${TABLE}`);
    expect(edited(TABLE.replace("two", "¦two"), "x\ny")).toBe(
      "| a | b |\n| - | - |\n| one | ¦x\nytwo |",
    );
  });
});

describe("asCellText", () => {
  it.each([
    ["a\nb\r\nc", "a b c"],
    ["a | b", "a \\| b"],
    ["a \\| b", "a \\| b"],
  ])("writes %j as %j", (text, cell) => {
    expect(asCellText(text)).toBe(cell);
  });
});

describe("caretInCells", () => {
  /** `text` after its caret moves to where `to` has its own, as `userEvent` says. */
  function moved(text: string, to: string, userEvent: string) {
    const state = tableState(text, caretInCells);
    const anchor = tableState(to).selection.main.head;
    return shown(state.update({ selection: { anchor }, userEvent }).state);
  }

  it.each([
    ["a row's start, to its first text", "¦| a | b |", "| ¦a | b |"],
    ["a row's end, to its last text", "| a | b |¦", "| a | b¦ |"],
    ["the padding after a cell's text, to its end", "| a ¦| b |", "| a¦ | b |"],
    ["the padding before a cell's text, to its start", "| a |¦ b |", "| a | ¦b |"],
  ])("puts a caret clicked on %s", (_, at, row) => {
    const rest = "\n| - | - |\n| one¦ | two |";
    const clean = rest.replace("¦", "");
    expect(moved(`| a | b |${rest}`, `${at}${clean}`, "select.pointer")).toBe(`${row}${clean}`);
  });

  it.each([
    [
      "on from a cell's text, to the next cell's",
      "| a¦ | b |\n| - | - |",
      "| a ¦| b |\n| - | - |",
      "| a | ¦b |\n| - | - |",
    ],
    [
      "back from a cell's text, to the one before's",
      "| a | ¦b |\n| - | - |",
      "| a |¦ b |\n| - | - |",
      "| a¦ | b |\n| - | - |",
    ],
    [
      "on from a row's last text, to the next row's first",
      "| a | b¦ |\n| - | - |\n| c | d |",
      "| a | b ¦|\n| - | - |\n| c | d |",
      "| a | b |\n| - | - |\n| ¦c | d |",
    ],
    [
      "back from a row's first text, to the last of the row before's three",
      "| a | b | c |\n| - | - | - |\n| ¦d | e | f |",
      "| a | b | c |\n| - | - | - |\n|¦ d | e | f |",
      "| a | b | c¦ |\n| - | - | - |\n| d | e | f |",
    ],
    [
      "back from a row's first text, to the row before's last",
      "| a | b |\n| - | - |\n| ¦c | d |",
      "| a | b |\n| - | - |\n|¦ c | d |",
      "| a | b¦ |\n| - | - |\n| c | d |",
    ],
    [
      "on from the last row's last text, out of the table",
      "| a¦ |\n| - |\nx",
      "| a ¦|\n| - |\nx",
      "| a |\n¦| - |\nx",
    ],
    [
      "back from the header's first text, out of the table",
      "x\n| ¦a |\n| - |",
      "x\n|¦ a |\n| - |",
      "x¦\n| a |\n| - |",
    ],
    [
      "into an empty cell, to its one place",
      "| a¦ |     |\n| - | - |",
      "| a ¦|     |\n| - | - |",
      "| a | ¦    |\n| - | - |",
    ],
  ])("moves a caret stepping %s", (_, from, to, after) => {
    expect(moved(from, to, "select")).toBe(after);
  });

  it.each([
    ["down", "| a¦ |\n| - |\n| b |", "| a |\n| -¦ |\n| b |", "| a |\n| - |\n| ¦b |"],
    ["up", "| a |\n| - |\n| b¦ |", "| a |\n| -¦ |\n| b |", "| a¦ |\n| - |\n| b |"],
  ])(
    "moves a caret that lands on the delimiter row going %s to the row it was going to",
    (_, from, to, after) => {
      expect(moved(from, to, "select")).toBe(after);
    },
  );

  it("keeps a click in the padding beside the text the caret was at the end of in that cell", () => {
    // A key from there goes on to the next cell: a click stays in the cell clicked.
    const from = "| a¦ | b |\n| - | - |";
    expect(moved(from, "| a ¦| b |\n| - | - |", "select.pointer")).toBe(from);
    const back = "| a | ¦b |\n| - | - |";
    expect(moved(back, "| a |¦ b |\n| - | - |", "select.pointer")).toBe(back);
  });

  it.each([
    [
      "End, to the row's last text",
      "| a¦b | c |\n| - | - |",
      "| ab | c |¦\n| - | - |",
      "| ab | c¦ |\n| - | - |",
    ],
    [
      "Home, to the row's first text",
      "| ab | c¦ |\n| - | - |",
      "¦| ab | c |\n| - | - |",
      "| ¦ab | c |\n| - | - |",
    ],
    [
      "a key into a cell's padding from elsewhere, to that cell's text",
      "¦x\n| ab | c |\n| - | - |",
      "x\n| ab ¦| c |\n| - | - |",
      "x\n| ab¦ | c |\n| - | - |",
    ],
    [
      "a key onto a row with no cell, nowhere",
      "| a¦ |\n| - |\n|",
      "| a |\n| - |\n¦|",
      "| a |\n| - |\n¦|",
    ],
    [
      "a key onto the delimiter row of a header with no row, to the header",
      "| a |\n| - |\n¦x",
      "| a |\n| -¦ |\nx",
      "| a¦ |\n| - |\nx",
    ],
  ])("moves a caret landing off the text by %s", (_, from, to, after) => {
    expect(moved(from, to, "select")).toBe(after);
  });

  it("moves each caret of several, and keeps which is the main one", () => {
    const state = tableState("x\n| a | b |\n| - | - |", caretInCells);
    const selection = EditorSelection.create(
      [EditorSelection.cursor(0), EditorSelection.cursor(2)],
      1,
    );
    const next = state.update({ selection }).state;
    expect(next.selection.mainIndex).toBe(1);
    expect(next.selection.ranges.map((range) => range.head)).toEqual([0, 4]);
  });

  it("changes nothing of a transaction that moves no caret off a cell's text", () => {
    const state = tableState("| ¦ab |\n| - |", caretInCells);
    const tr = state.update({ selection: { anchor: 3 }, userEvent: "select" });
    expect(tr.selection?.main.head).toBe(3);
    expect(tr.isUserEvent("select")).toBe(true);
  });

  it("leaves a caret in a cell's text, a selection, and a caret outside tables where they are", () => {
    expect(moved("| ¦ab |\n| - |", "| a¦b |\n| - |", "select")).toBe("| a¦b |\n| - |");
    expect(moved("¦text\n\n| a |\n| - |", "te¦xt\n\n| a |\n| - |", "select")).toBe(
      "te¦xt\n\n| a |\n| - |",
    );
    const state = tableState("| ¦ab | c |\n| - | - |", caretInCells);
    expect(shown(state.update({ selection: { anchor: 0, head: 6 } }).state)).toBe(
      "«| ab |» c |\n| - | - |",
    );
  });

  it("leaves the caret an edit puts on the delimiter row there, where a table is typed", () => {
    const state = tableState("| a |\n| -¦", caretInCells);
    const typed = state.update({ changes: { from: 9, insert: " |" }, selection: { anchor: 11 } });
    expect(shown(typed.state)).toBe("| a |\n| - |¦");
  });
});
