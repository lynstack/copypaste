import { Table, type LeafBlockParser, type MarkdownConfig } from "@lezer/markdown";

/** Whether `text` has a pipe no backslash escapes, from `start` on. */
function hasPipe(text: string, start: number): boolean {
  for (let i = start; i < text.length; i++) {
    if (text[i] === "|") return true;
    if (text[i] === "\\") i++;
  }
  return false;
}

const [gfmTable] = Table.parseBlock ?? [];

/**
 * GFM's tables, but a table ends before a line with no pipe, as in Obsidian: in GFM such a line
 * is one more row, so text typed right under a table would go into its first column.
 */
export const PipedTable: MarkdownConfig = {
  ...Table,
  parseBlock: gfmTable
    ? [
        {
          ...gfmTable,
          leaf(cx, leaf) {
            const table = gfmTable.leaf?.(cx, leaf);
            if (!table) return null;
            const piped: LeafBlockParser = {
              // A delimiter row has a pipe too, so every line under the header needs one.
              nextLine(context, line, block) {
                if (!hasPipe(line.text, line.basePos)) return table.finish(context, block);
                return table.nextLine(context, line, block);
              },
              finish: (context, block) => table.finish(context, block),
            };
            return piped;
          },
        },
      ]
    : [],
};
