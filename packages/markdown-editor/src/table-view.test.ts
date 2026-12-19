// @vitest-environment jsdom
import { StateEffect } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { editorOf } from "../test/editor.ts";

const TABLE = "| a   | **b** |\n| :-- | --: |\n| one |     |";
const DOC = `text\n\n${TABLE}\n\nafter`;
const START = 6;

/** The editor's lines as drawn: each one's classes and its text. */
const lines = (editor: ReturnType<typeof editorOf>) =>
  Array.from(editor.field().querySelectorAll(".cm-line"), (line) => [
    line.className.replace("cm-line", "").trim(),
    line.textContent,
  ]);

/** The cells drawn in each row: each one's classes and its text. */
const cells = (editor: ReturnType<typeof editorOf>) =>
  Array.from(editor.field().querySelectorAll(".cm-md-table-row"), (row) =>
    Array.from(row.querySelectorAll(".cm-md-cell"), (cell) => [
      cell.className.replace("cm-md-cell", "").trim(),
      cell.textContent,
    ]),
  );

describe("a table", () => {
  it("is drawn as rows of cells, its pipes, padding and delimiter row hidden", () => {
    const editor = editorOf(DOC);
    expect(lines(editor)).toEqual([
      ["", "text"],
      ["", ""],
      ["cm-md-table-row cm-md-table-head", "ab"],
      ["cm-md-table-divider", ""],
      ["cm-md-table-row cm-md-table-last", "one     "],
      ["", ""],
      ["", "after"],
    ]);
  });

  it("marks only the last of a table's rows as its last", () => {
    const editor = editorOf("| a |\n| - |\n| b |\n| c |");
    expect(lines(editor).map(([classes]) => classes)).toEqual([
      "cm-md-table-row cm-md-table-head",
      "cm-md-table-divider",
      "cm-md-table-row",
      "cm-md-table-row cm-md-table-last",
    ]);
  });

  it("draws each cell's text in a box lined up as its column says, an empty cell's too", () => {
    const editor = editorOf(DOC);
    expect(cells(editor)).toEqual([
      [
        ["cm-md-cell-left", "a"],
        ["cm-md-cell-right", "b"],
      ],
      [
        ["cm-md-cell-left", "one"],
        ["", "     "],
      ],
    ]);
    expect(cells(editorOf("| a |\n| - |\n||"))[1]).toEqual([["", ""]]);
    expect(cells(editorOf("| a | b |\n| - | :-: |"))).toEqual([
      [
        ["", "a"],
        ["cm-md-cell-center", "b"],
      ],
    ]);
  });

  it.each([
    ["padded", "| a   | b   |\n| --- | --- |\n| one | two |", "one", 0],
    ["padded, in its last column", "| a   | b   |\n| --- | --- |\n| one | two |", "two", 1],
    ["with no space by its pipes", "|a|b|\n|-|-|\n|one|two|", "one", 0],
    ["at the end of a row no pipe ends", "a|b\n-|-\none|two", "two", 1],
  ])("has the browser's caret at the end of a cell's text in its box: %s", (_, text, cell, n) => {
    const editor = editorOf(text);
    editor.view.focus();
    editor.caretAt(text.indexOf(cell) + cell.length);
    const focusNode = document.getSelection()?.focusNode;
    const at = focusNode instanceof Element ? focusNode : focusNode?.parentElement;
    const row = defined(editor.field().querySelectorAll(".cm-md-table-row")[1]);
    expect(at?.closest(".cm-md-cell")).toBe(row.querySelectorAll(".cm-md-cell")[n]);
  });

  it("holds what is drawn at either end of a cell's text, as another device's caret, in its box", () => {
    class Mark extends WidgetType {
      toDOM() {
        return Object.assign(document.createElement("i"), { className: "mark" });
      }
    }
    const text = "| a   | bcd |\n| --- | --- |";
    const editor = editorOf(text);
    const mark = Decoration.widget({ widget: new Mark(), side: 1 });
    const ends = [text.indexOf("bcd"), text.indexOf("bcd") + 3].map((pos) => mark.range(pos));
    const marks = EditorView.decorations.of(Decoration.set(ends));
    editor.view.dispatch({ effects: StateEffect.appendConfig.of(marks) });
    const drawn = Array.from(editor.field().querySelectorAll(".mark"), (el) => el.parentElement);
    const second = editor.field().querySelectorAll(".cm-md-cell")[1];
    expect(drawn).toEqual([second, second]);
  });

  it("hides a lone pipe, a row with no cell", () => {
    const editor = editorOf("| a |\n| - |\n|");
    expect(cells(editor)).toEqual([[["", "a"]], []]);
    expect(lines(editor)[2]).toEqual(["cm-md-table-row cm-md-table-last", ""]);
  });

  it("draws no two cells side by side alike, which an IME's composition would make one", () => {
    const editor = editorOf("| a | a | a |\n| - | - | - |");
    const boxes = Array.from(editor.field().querySelectorAll(".cm-md-cell"), (cell) =>
      cell.getAttribute("data-column"),
    );
    expect(boxes).toEqual(["0", "1", "2"]);
  });

  it("keeps a cell one box around the formats in its text", () => {
    const editor = editorOf("| a **b** c |\n| - |");
    expect(cells(editor)).toEqual([[["", "a b c"]]]);
    expect(editor.styled("cm-md-strong")).toEqual(["b"]);
  });

  it("shows the text of the cell the selection is in as typed, and of no other", () => {
    const editor = editorOf("| **a** x | **b** |\n| - | - |");
    editor.caretAt(9);
    expect(editor.styled("cm-md-strong")).toEqual(["**a**", "b"]);
  });

  it("gives every row the same columns: each weighed by its longest text, the widest capped", () => {
    const long = "x".repeat(80);
    const editor = editorOf(`| a | bbbbbbbb |\n| - | - |\n| cc | d |\n| e | f | ${long} |`);
    const styles = Array.from(editor.field().querySelectorAll(".cm-md-table-row"), (row) =>
      row.getAttribute("style"),
    );
    const pad = "var(--md-cell-pad, 1rem)";
    expect(new Set(styles)).toEqual(
      new Set([
        [
          `--md-columns: minmax(calc(3ch + ${pad}), 3fr) minmax(calc(7ch + ${pad}), 9fr)`,
          ` minmax(calc(7ch + ${pad}), 61fr); --md-width: 73; --md-column-count: 3;`,
        ].join(""),
      ]),
    );
  });

  it("weighs an empty column as one character", () => {
    const editor = editorOf("|     |\n| --- |");
    expect(editor.field().querySelector(".cm-md-table-row")?.getAttribute("style")).toBe(
      "--md-columns: minmax(calc(2ch + var(--md-cell-pad, 1rem)), 2fr); --md-width: 2; --md-column-count: 1;",
    );
  });

  it("shows its delimiter row as typed while a caret is on it, where a table is typed", () => {
    const editor = editorOf(DOC);
    editor.view.dispatch({
      changes: { from: START + TABLE.indexOf(":--") + 3, insert: "-" },
      selection: { anchor: START + TABLE.indexOf(":--") + 4 },
    });
    expect(lines(editor)[3]).toEqual(["", "| :--- | --: |"]);
    expect(editor.styled("cm-md-table-typed")).toEqual(["| :--- | --: |"]);
    editor.caretAt(0);
    expect(lines(editor)[3]).toEqual(["cm-md-table-divider", ""]);
  });

  it("draws a table in a quote after the quote's markers", () => {
    const editor = editorOf("> | a |\n> | - |\n> | b |");
    expect(cells(editor)).toEqual([[["", "a"]], [["", "b"]]]);
    expect(editor.styled("cm-md-table-typed")).toEqual([]);
  });

  it("draws again as its text changes, and draws no table in code", () => {
    const editor = editorOf(DOC);
    editor.type(START + 3, "x");
    expect(cells(editor)[0]?.[0]).toEqual(["cm-md-cell-left", "ax"]);
    expect(cells(editorOf("```\n| a |\n| - |\n```"))).toEqual([]);
  });

  it("escapes a pipe typed in a cell where it is typed, then formats the table", () => {
    const editor = editorOf("| a   | b   |\n| --- | --- |");
    editor.type(3, "x");
    editor.type(4, "|");
    expect(editor.text()).toBe("| ax\\| | b   |\n| ---- | --- |");
    expect(editor.caret()).toBe(6);
  });

  it("draws a space typed after a cell's text with it, while the caret is after the space", () => {
    const editor = editorOf("| ab  | c   |\n| --- | --- |");
    editor.type(4, " ");
    expect(editor.text()).toBe("| ab  | c   |\n| --- | --- |");
    expect(editor.caret()).toBe(5);
    expect(cells(editor)[0]).toEqual([
      ["", "ab "],
      ["", "c"],
    ]);
    editor.type(5, "d");
    expect(editor.text()).toBe("| ab d | c   |\n| ---- | --- |");
    editor.caretAt(0);
    expect(cells(editor)[0]?.[0]).toEqual(["", "ab d"]);
  });

  it("draws no padding past a cell's text for a caret in the text, or a selection", () => {
    const editor = editorOf("| ab  | c   |\n| --- | --- |");
    editor.caretAt(4);
    expect(cells(editor)[0]?.[0]).toEqual(["", "ab"]);
    editor.view.dispatch({ selection: { anchor: 2, head: 5 } });
    expect(cells(editor)[0]?.[0]).toEqual(["", "ab"]);
  });

  it("keeps the caret a click puts on a row's edge or its delimiter row in a cell's text", () => {
    const editor = editorOf(DOC);
    editor.view.dispatch({ selection: { anchor: START }, userEvent: "select.pointer" });
    expect(editor.caret()).toBe(START + 2);
    editor.view.dispatch({
      selection: { anchor: START + TABLE.indexOf(":--") },
      userEvent: "select",
    });
    expect(editor.caret()).toBe(START + TABLE.indexOf("one"));
  });
});

describe("a table's keys", () => {
  const selection = (editor: ReturnType<typeof editorOf>) => {
    const { from, to } = editor.view.state.selection.main;
    return editor.text().slice(from, to);
  };

  it("has Tab select the next cell's text and Shift-Tab the one before's, before a list's keys", () => {
    const editor = editorOf(DOC);
    editor.caretAt(START + 2);
    editor.press("Tab");
    expect(selection(editor)).toBe("**b**");
    editor.view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }),
    );
    expect(selection(editor)).toBe("a");
  });

  it("has Enter go to the cell below, and under the last row add a row", () => {
    const editor = editorOf(DOC);
    editor.caretAt(START + 3);
    editor.press("Enter");
    expect(editor.caret()).toBe(START + TABLE.indexOf("one") + 3);
    editor.press("Enter");
    expect(editor.text()).toBe(`text\n\n${TABLE}\n| ¦    |     |\n\nafter`.replace("¦", ""));
    expect(editor.caret()).toBe(START + TABLE.length + 3);
  });

  it("has Up and Down move between rows in a column, and out of the table past its ends", () => {
    const editor = editorOf(DOC);
    editor.caretAt(START + TABLE.indexOf("one") + 1);
    editor.press("ArrowUp");
    expect(editor.caret()).toBe(START + 3);
    editor.press("ArrowUp");
    expect(editor.caret()).toBe(START - 1);
    editor.caretAt(START + 3);
    editor.press("ArrowDown");
    expect(editor.caret()).toBe(START + TABLE.indexOf("one") + 3);
    editor.press("ArrowDown");
    expect(editor.caret()).toBe(START + TABLE.length + 1);
  });

  it("has Up and Down enter a table from the line beside it, at its first cell", () => {
    const editor = editorOf(`${TABLE}\nafter`);
    editor.caretAt(TABLE.length + 3);
    editor.press("ArrowUp");
    expect(editor.caret()).toBe(TABLE.indexOf("one") + 3);
    const below = editorOf(`text\n${TABLE}`);
    below.caretAt(2);
    below.press("ArrowDown");
    expect(below.caret()).toBe(5 + 2);
  });

  it("leaves Up and Down to the text away from tables, and with a selection", () => {
    const editor = editorOf(`one\ntwo\n\n${TABLE}`);
    editor.caretAt(1);
    editor.press("ArrowDown");
    expect(editor.caret()).toBe(1);
    editor.view.dispatch({ selection: { anchor: 10, head: 11 } });
    editor.press("ArrowDown");
    expect(editor.view.state.selection.main.head).toBe(11);
  });

  it("selects the table over Backspace on the line under it, then deletes it", () => {
    const editor = editorOf(`${TABLE}\nafter`);
    editor.caretAt(TABLE.length + 1);
    editor.press("Backspace");
    expect(lines(editor).map(([classes]) => classes)).toEqual([
      "cm-md-table-row cm-md-table-head cm-md-table-selected",
      "cm-md-table-divider",
      "cm-md-table-row cm-md-table-last cm-md-table-selected",
      "",
    ]);
    editor.press("Backspace");
    expect(editor.text()).toBe("after");
  });

  it("selects the table no more once the caret moves", () => {
    const editor = editorOf(`${TABLE}\nafter`);
    editor.caretAt(TABLE.length + 1);
    editor.press("Backspace");
    editor.caretAt(TABLE.length + 2);
    expect(editor.field().querySelectorAll(".cm-md-table-selected")).toHaveLength(0);
  });

  it("keeps the pipes beside a cell's text from Backspace and Delete", () => {
    const editor = editorOf(TABLE);
    editor.caretAt(TABLE.indexOf("one"));
    expect(editor.press("Backspace")).toBe(false);
    editor.caretAt(TABLE.indexOf("one") + 3);
    expect(editor.press("Delete")).toBe(false);
    expect(editor.text()).toBe(TABLE);
  });

  it("leaves Up on the text's first line and Down on its last to the text", () => {
    const editor = editorOf("text\nmore");
    editor.caretAt(0);
    expect(editor.press("ArrowUp")).toBe(true);
    editor.caretAt(9);
    expect(editor.press("ArrowDown")).toBe(true);
    expect(editor.caret()).toBe(9);
  });

  it.each([
    [
      "Down to the line below the caret's in a cell whose text wraps",
      "ArrowDown",
      { top: 10, bottom: 30 },
      40,
      7,
    ],
    ["Up to the line above the caret's", "ArrowUp", { top: 40, bottom: 60 }, 30, 7],
    [
      "Down to the row below from the cell's last line",
      "ArrowDown",
      { top: 40, bottom: 60 },
      null,
      null,
    ],
    [
      "Up to the row above from the cell's first line",
      "ArrowUp",
      { top: 0, bottom: 20 },
      null,
      null,
    ],
  ] as const)("moves %s", (_, key, caret, y, landed) => {
    const doc = "| a   |\n| --- |\n| long text |\n| b   |";
    const editor = editorOf(doc);
    const head = doc.indexOf("long") + 2;
    editor.caretAt(head);
    // The cell is drawn from 0 to 60 px down, three lines of 20 px, the caret on one of them.
    vi.spyOn(editor.view, "defaultLineHeight", "get").mockReturnValue(20);
    vi.spyOn(editor.view, "coordsAtPos").mockReturnValue({ left: 5, right: 5, ...caret });
    const cell = defined(editor.field().querySelectorAll(".cm-md-cell")[1]);
    cell.getBoundingClientRect = () => new DOMRect(0, 0, 100, 60);
    const asked: { x: number; y: number }[] = [];
    vi.spyOn(editor.view, "posAtCoords").mockImplementation((point: { x: number; y: number }) => {
      asked.push(point);
      return doc.indexOf("long") + defined(landed ?? 0);
    });
    editor.press(key);
    if (landed === null) {
      expect(asked).toEqual([]);
      const row = key === "ArrowDown" ? doc.indexOf("b") + 1 : doc.indexOf("a") + 1;
      expect(editor.caret()).toBe(row);
    } else {
      expect(asked).toEqual([{ x: 5, y }]);
      expect(editor.caret()).toBe(doc.indexOf("long") + landed);
    }
  });

  it.each([
    ["nowhere new", 2],
    ["outside the cell", -3],
  ])("moves to the next row where the line below in the cell reads as %s", (_, offset) => {
    const doc = "| a   |\n| --- |\n| long text |\n| b   |";
    const editor = editorOf(doc);
    editor.caretAt(doc.indexOf("long") + 2);
    vi.spyOn(editor.view, "defaultLineHeight", "get").mockReturnValue(20);
    vi.spyOn(editor.view, "coordsAtPos").mockReturnValue({
      left: 5,
      right: 5,
      top: 10,
      bottom: 30,
    });
    const cell = defined(editor.field().querySelectorAll(".cm-md-cell")[1]);
    cell.getBoundingClientRect = () => new DOMRect(0, 0, 100, 60);
    vi.spyOn(editor.view, "posAtCoords").mockReturnValue(doc.indexOf("long") + offset);
    editor.press("ArrowDown");
    expect(editor.caret()).toBe(doc.indexOf("b") + 1);
  });

  it("goes to the last cell of a shorter row below, and leaves text with no table alone", () => {
    const editor = editorOf("| a | b |\n| - | - |\n| c | d |\n| e |");
    editor.caretAt(editor.text().indexOf("d") + 1);
    editor.press("ArrowDown");
    expect(editor.caret()).toBe(editor.text().indexOf("e") + 1);
    const alone = editorOf("text");
    alone.caretAt(2);
    expect(alone.press("ArrowUp")).toBe(true);
    expect(alone.press("ArrowDown")).toBe(true);
    expect(alone.caret()).toBe(2);
  });
});
