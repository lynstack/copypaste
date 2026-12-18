import { syntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { tableState } from "../test/tables.ts";

/** The text of each table in `text`, and of each row under its header. */
function tablesOf(text: string) {
  const state = tableState(text);
  const tables: { table: string; rows: string[] }[] = [];
  syntaxTree(state).iterate({
    enter: ({ name, node }) => {
      if (name !== "Table") return;
      tables.push({
        table: state.sliceDoc(node.from, node.to),
        rows: node.getChildren("TableRow").map((row) => state.sliceDoc(row.from, row.to)),
      });
    },
  });
  return tables;
}

const HEAD = "| a | b |\n| - | - |";

describe("a table", () => {
  it.each([
    ["a header and its delimiter row", HEAD, [{ table: HEAD, rows: [] }]],
    [
      "the lines with a pipe under them, as rows",
      `${HEAD}\n| c | d |\ne | f`,
      [{ table: `${HEAD}\n| c | d |\ne | f`, rows: ["| c | d |", "e | f"] }],
    ],
    [
      "nothing of a line with no pipe, which GFM reads as a row",
      `${HEAD}\n| c | d |\ntext\n| e |`,
      [{ table: `${HEAD}\n| c | d |`, rows: ["| c | d |"] }],
    ],
    [
      "a line whose pipe comes second, as a row",
      `${HEAD}\nc|d`,
      [{ table: `${HEAD}\nc|d`, rows: ["c|d"] }],
    ],
    [
      "nothing of a line whose only pipe is escaped",
      `${HEAD}\na \\| b`,
      [{ table: HEAD, rows: [] }],
    ],
    [
      "nothing of a line with no pipe right under the delimiter row",
      `${HEAD}\ntext`,
      [{ table: HEAD, rows: [] }],
    ],
    ["nothing where the delimiter row has another count of columns", "| a | b |\n| - |\n| c |", []],
    ["nothing of text with a pipe and no delimiter row", "a | b\nc | d", []],
    [
      "a quote's rows, without its markers",
      `> | a |\n> | - |\n> | c |\n> text`,
      [{ table: "| a |\n> | - |\n> | c |", rows: ["| c |"] }],
    ],
  ])("is %s", (_, text, tables) => {
    expect(tablesOf(text)).toEqual(tables);
  });

  it("leaves the line that ends it a paragraph of its own", () => {
    const state = tableState(`${HEAD}\ntext *here*`);
    const names: string[] = [];
    syntaxTree(state).iterate({ enter: ({ name }) => void names.push(name) });
    expect(names.filter((name) => name === "Paragraph" || name === "Emphasis")).toEqual([
      "Paragraph",
      "Emphasis",
    ]);
  });
});
