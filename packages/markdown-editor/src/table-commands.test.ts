import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { markdownKeys } from "./markdown-keys.ts";
import {
  TABLE_COMMANDS,
  tableCommand,
  tableCommandsAt,
  type TableCommand,
} from "./table-commands.ts";
import { ran } from "../test/commands.ts";
import { tableState } from "../test/tables.ts";

/** What `command` gives on `text`; null where it has nothing to do. */
const run = (command: TableCommand, text: string, extensions = markdownKeys) =>
  ran(tableCommand(command), text, extensions, "¦").text;

const HEAD = "| a   | b   |\n| --- | --- |";
const BODY = `${HEAD}\n| c   | d   |\n| e   | f   |`;
const at = (text: string, cell: string) => text.replace(`${cell} `, `${cell}¦ `);

describe("tableCommand", () => {
  it.each([
    ["rowAbove", at(BODY, "d"), `${HEAD}\n|     | ¦    |\n| c   | d   |\n| e   | f   |`],
    ["rowBelow", at(BODY, "d"), `${HEAD}\n| c   | d   |\n|     | ¦    |\n| e   | f   |`],
    ["rowBelow", at(BODY, "b"), `${HEAD}\n|     | ¦    |\n| c   | d   |\n| e   | f   |`],
    ["rowUp", at(BODY, "f"), `${HEAD}\n| e   | f¦   |\n| c   | d   |`],
    ["rowDown", at(BODY, "c"), `${HEAD}\n| e   | f   |\n| c¦   | d   |`],
    ["duplicateRow", at(BODY, "c"), `${HEAD}\n| c   | d   |\n| c¦   | d   |\n| e   | f   |`],
    ["duplicateRow", at(BODY, "b"), `${HEAD}\n| a   | b¦   |\n| c   | d   |\n| e   | f   |`],
    ["deleteRow", at(BODY, "d"), `${HEAD}\n| e   | f¦   |`],
    ["deleteRow", at(BODY, "f"), `${HEAD}\n| c   | d¦   |`],
    ["deleteRow", at(`${HEAD}\n| c   | d   |`, "d"), `| a   | b¦   |\n| --- | --- |`],
    [
      "columnLeft",
      at(BODY, "d"),
      "| a   |     | b   |\n| --- | --- | --- |\n| c   | ¦    | d   |\n| e   |     | f   |",
    ],
    [
      "columnRight",
      at(BODY, "d"),
      "| a   | b   |     |\n| --- | --- | --- |\n| c   | d   | ¦    |\n| e   | f   |     |",
    ],
    ["columnToLeft", at(BODY, "d"), "| b   | a   |\n| --- | --- |\n| d¦   | c   |\n| f   | e   |"],
    ["columnToRight", at(BODY, "c"), "| b   | a   |\n| --- | --- |\n| d   | c¦   |\n| f   | e   |"],
    ["alignLeft", at(BODY, "d"), `| a   | b   |\n| --- | :-- |\n| c   | d¦   |\n| e   | f   |`],
    ["alignCenter", at(BODY, "d"), `| a   | b   |\n| --- | :-: |\n| c   | d¦   |\n| e   | f   |`],
    ["alignRight", at(BODY, "c"), `| a   | b   |\n| --: | --- |\n| c¦   | d   |\n| e   | f   |`],
    [
      "duplicateColumn",
      at(BODY, "c"),
      "| a   | a   | b   |\n| --- | --- | --- |\n| c   | c¦   | d   |\n| e   | e   | f   |",
    ],
    ["deleteColumn", at(BODY, "c"), "| b   |\n| --- |\n| d¦   |\n| f   |"],
    ["deleteColumn", at(BODY, "d"), "| a   |\n| --- |\n| c¦   |\n| e   |"],
  ] as const)("%s at %j", (command, text, after) => {
    expect(run(command, text)).toBe(after);
  });

  it("puts a new column's alignment, none, where the column goes", () => {
    const aligned = "| a   | b   |\n| :-- | --: |\n| c¦   | d   |";
    expect(run("columnRight", aligned)).toBe(
      "| a   |     | b   |\n| :-- | --- | --: |\n| c   | ¦    | d   |",
    );
    expect(run("columnLeft", aligned)).toBe(
      "|     | a   | b   |\n| --- | :-- | --: |\n| ¦    | c   | d   |",
    );
  });

  it("puts a new column between two others, with no alignment", () => {
    expect(run("columnRight", "| a¦ | b | c |\n| :- | :-: | -: |")).toBe(
      "| a   |     | b   | c   |\n| :-- | --- | :-: | --: |".replace("|     |", "| ¦    |"),
    );
  });

  it("duplicates a column beside itself, whatever columns follow", () => {
    expect(run("duplicateColumn", "| a¦ | b | c |\n| :- | - | -: |")).toBe(
      "| a   | a¦   | b   | c   |\n| :-- | :-- | --- | --: |",
    );
  });

  it("leaves the caret at the end of its cell's text past columns of other widths", () => {
    expect(run("rowDown", "| wide header | b |\n| - | - |\n| c | dd¦ |\n| e | f |")).toBe(
      "| wide header | b   |\n| ----------- | --- |\n| e           | f   |\n| c           | dd¦  |",
    );
  });

  it("writes a table under text, in a quote, where it is", () => {
    expect(run("rowBelow", "text\n\n> | a¦ |\n> | - |")).toBe(
      "text\n\n> | a   |\n> | --- |\n> | ¦    |",
    );
  });

  it("takes a column's alignment along as it moves, is duplicated or loses a neighbor", () => {
    const aligned = "| a   | b   |\n| :-- | --: |\n| c¦   | d   |";
    expect(run("columnToRight", aligned)).toBe("| b   | a   |\n| --: | :-- |\n| d   | c¦   |");
    expect(run("duplicateColumn", aligned)).toBe(
      "| a   | a   | b   |\n| :-- | :-- | --: |\n| c   | c¦   | d   |",
    );
    expect(run("deleteColumn", aligned)).toBe("| b   |\n| --: |\n| d¦   |");
    expect(run("resetAlign", aligned)).toBe("| a   | b   |\n| --- | --: |\n| c¦   | d   |");
  });

  it.each([
    [
      "sortAscending",
      "| n   |\n| --- |\n| b10¦ |\n| a   |\n| b9  |",
      "| n   |\n| --- |\n| a   |\n| b9  |\n| b10¦ |",
    ],
    [
      "sortDescending",
      "| n   |\n| --- |\n| b9¦  |\n| a   |\n| b10 |",
      "| n   |\n| --- |\n| b10 |\n| b9¦  |\n| a   |",
    ],
    [
      "sortAscending",
      "| n¦   | m   |\n| --- | --- |\n| b   | 1   |\n| a   | 2   |",
      "| n¦   | m   |\n| --- | --- |\n| a   | 2   |\n| b   | 1   |",
    ],
  ] as const)(
    "%s orders the rows under the header by the caret's column, numbers by value",
    (command, text, after) => {
      expect(run(command, text)).toBe(after);
    },
  );

  it("writes the table formatted, with a cell for each column, whatever its rows had", () => {
    expect(run("rowBelow", "|a|bbbb|\n|-|:-:|\n|c¦|\n|d|e|extra|")).toBe(
      "| a   | bbbb |\n| --- | :--: |\n| c   |      |\n| ¦    |      |\n| d   | e    |",
    );
  });

  it("keeps the markup of the quote or the list item a table is in", () => {
    expect(run("rowBelow", "> | a¦ |\n> | - |")).toBe("> | a   |\n> | --- |\n> | ¦    |");
    expect(run("columnRight", "- | a¦ |\n  | - |\n  | b |")).toBe(
      "- | a   |     |\n  | --- | --- |\n  | b   |     |".replace("|     |\n", "| ¦    |\n"),
    );
  });

  it("changes only what differs, as an edit other devices' carets map through", () => {
    const { transactions } = ran(tableCommand("rowBelow"), at(BODY, "f"), markdownKeys, "¦");
    const changes: [number, number, string][] = [];
    transactions[0]?.changes.iterChanges((from, to, _a, _b, text) =>
      changes.push([from, to, text.toString()]),
    );
    expect(changes).toEqual([[BODY.length, BODY.length, "\n|     |     |"]]);
    expect(transactions[0]?.isUserEvent("input")).toBe(true);
    expect(transactions[0]?.scrollIntoView).toBe(true);
  });

  it.each([
    ["a row added in the middle", "rowAbove", at(BODY, "c"), [[30, 30, "    |     |\n| "]]],
    ["a column aligned", "alignCenter", at(BODY, "d"), [[22, 25, ":-:"]]],
    ["rows sorted that were in order", "sortAscending", at(BODY, "c"), []],
  ] as const)("changes only what differs: %s", (_, command, text, expected) => {
    const { transactions } = ran(tableCommand(command), text, markdownKeys, "¦");
    const changes: [number, number, string][] = [];
    transactions[0]?.changes.iterChanges((from, to, _a, _b, inserted) =>
      changes.push([from, to, inserted.toString()]),
    );
    expect(changes).toEqual(expected);
    expect(transactions).toHaveLength(1);
  });

  it.each([
    ["outside a table", "rowBelow", "plain¦"],
    ["on the delimiter row", "rowBelow", "| a |\n| -¦ |"],
    ["where the command has nothing to do", "rowAbove", "| a¦ |\n| - |"],
  ] as const)("does nothing %s", (_, command, text) => {
    expect(run(command, text)).toBeNull();
  });
});

describe("tableCommandsAt", () => {
  /** The commands with nothing to do at `text`'s caret. */
  const cannot = (text: string) => {
    const found = tableCommandsAt(tableState(text));
    return found && TABLE_COMMANDS.filter((command) => !found.can[command]);
  };

  it.each([
    [
      "the header's cell",
      at(BODY, "a"),
      ["rowAbove", "rowUp", "rowDown", "deleteRow", "columnToLeft", "resetAlign"],
    ],
    ["the first row under the header", at(BODY, "c"), ["rowUp", "columnToLeft", "resetAlign"]],
    ["the last row, in the last column", at(BODY, "f"), ["rowDown", "columnToRight", "resetAlign"]],
    [
      "a table of one row and one column",
      "| a   |\n| --- |\n| b¦   |",
      [
        "rowUp",
        "rowDown",
        "columnToLeft",
        "columnToRight",
        "resetAlign",
        "deleteColumn",
        "sortAscending",
        "sortDescending",
      ],
    ],
    [
      "a header alone",
      "| a¦   |\n| --- |",
      [
        "rowAbove",
        "rowUp",
        "rowDown",
        "deleteRow",
        "columnToLeft",
        "columnToRight",
        "resetAlign",
        "deleteColumn",
        "sortAscending",
        "sortDescending",
      ],
    ],
  ])("leaves out what has nothing to do in %s", (_, text, commands) => {
    expect(cannot(text)).toEqual(commands);
  });

  it.each([
    ["left", "| a¦ |\n| :- |", "alignLeft"],
    ["center", "| a¦ |\n| :-: |", "alignCenter"],
    ["right", "| a¦ |\n| -: |", "alignRight"],
  ] as const)(
    "names a column aligned %s, and leaves that alignment out",
    (align, text, command) => {
      const found = tableCommandsAt(tableState(text));
      expect(found?.align).toBe(align);
      expect(found?.can).toMatchObject({ [command]: false, resetAlign: true });
      expect(tableCommandsAt(tableState("| a¦ |\n| - |"))?.align).toBeNull();
    },
  );

  it.each([
    ["outside a table", "plain¦", []],
    ["on the delimiter row", "| a |\n| -¦ |", []],
    ["with a selection across cells", "| «a | b» |\n| - | - |", []],
    ["in a cell past the header's columns", "| a |\n| - |\n| b | c¦ |", []],
    ["in read-only text", "| a¦ |\n| - |", EditorState.readOnly.of(true)],
  ])("is null %s", (_, text, extensions) => {
    expect(tableCommandsAt(tableState(text, extensions))).toBeNull();
  });
});
