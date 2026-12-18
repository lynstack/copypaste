import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { markdownKeys } from "./markdown-keys.ts";
import { EMPTY_TABLE, insertTable } from "./table-insert.ts";
import { ran } from "../test/commands.ts";
import { runInTable } from "../test/tables.ts";

const INSERTED = "| ¦    |     |\n| --- | --- |\n|     |     |";

describe("insertTable", () => {
  it("writes a header of two empty columns, its delimiter row and one empty row", () => {
    expect(EMPTY_TABLE).toBe(INSERTED.replace("¦", ""));
  });

  it.each([
    ["on a blank line, after a line break", "¦", `\n${INSERTED}\n`],
    ["on a line of spaces, after it", "text\n  ¦\nmore", `text\n  \n${INSERTED}\n\nmore`],
    ["under a line with text, a blank line between", "te¦xt\nmore", `text\n\n${INSERTED}\n\nmore`],
    ["under a selection's last line", "«one\ntw»o", `one\ntwo\n\n${INSERTED}\n`],
  ])("inserts an empty table %s, the caret in its first cell", (_, text, after) => {
    expect(runInTable(insertTable, text, markdownKeys)).toBe(after);
  });

  it("writes as typing does", () => {
    const { transactions } = ran(insertTable, "¦", [], "¦");
    expect(transactions.map((tr) => [tr.isUserEvent("input"), tr.scrollIntoView])).toEqual([
      [true, true],
    ]);
  });

  it.each([
    ["in a table", "| a¦ |\n| - |", []],
    ["with a selection that ends in a table", "«text\n\n| a» |\n| - |", []],
    ["with a selection that starts in a table", "| «a |\n| - |\n\ntext»", []],
    ["in read-only text", "¦", EditorState.readOnly.of(true)],
  ])("does nothing %s", (_, text, extensions) => {
    expect(runInTable(insertTable, text, extensions)).toBeNull();
  });
});
