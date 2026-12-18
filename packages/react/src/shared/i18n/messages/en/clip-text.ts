import type { EditorPhrase } from "@copypaste/markdown-editor/phrases";
import type { TableCommand } from "@copypaste/markdown-editor/tables";
import { size } from "./format";
import { common } from "./site";

/** The words of the clip's text: its editor, its toolbar and its view. */
export const text = {
  tooLarge: (maxBytes: number, files: boolean) =>
    files
      ? `Your text is over ${size(maxBytes)}, so it isn't being saved. Shorten it, or move it into a file.`
      : `Your text is over ${size(maxBytes)}, so it isn't being saved. Shorten it.`,
  moving: "Moving text to a file…",
  placeholder: (files: boolean): string =>
    files
      ? "Type or paste here. Screenshots and very long text are attached as files."
      : "Type or paste here.",
  label: "Clip content",
  characters: (count: string, n: number) => `${count} ${n === 1 ? "character" : "characters"}`,
  copy: "Copy text",
  /** The choice of how the text shows: formatted (Live Preview), or as typed (Source mode). */
  views: { label: "How the text shows", live: "Formatted", source: "Source" },
  hideKeyboard: "Hide keyboard",
  /** The menu that holds the toolbar's last buttons where it has no room for them. */
  moreFormats: "More formats",
  formatting: "Formatting",
  /** The words the editor itself shows, keyed as `@copypaste/markdown-editor` names them. */
  editor: {
    Copy: "Copy code",
    Copied: common.copied,
    "Couldn't copy": common.copyFailed,
  } satisfies Record<EditorPhrase, string>,
  /** Each format's name, as its button reads. */
  formats: {
    bold: "Bold",
    italic: "Italic",
    strike: "Strikethrough",
    code: "Inline code",
    quote: "Quote",
    bulletList: "Bulleted list",
    orderedList: "Numbered list",
    taskList: "To-do list",
    link: "Link",
    codeBlock: "Code block",
  },
  /** The button that sets a heading's level, and the heading of its choices. */
  heading: "Heading",
  headingLevels: "Heading level",
  /** A heading's level as its choice reads, 0 being text that is no heading. */
  headingLevel: (level: number) => (level === 0 ? "No heading" : `Heading ${level}`),
  /** Each edit's name, as its button reads. */
  edits: {
    undo: "Undo",
    redo: "Redo",
    indent: "Indent list item",
    outdent: "Unindent list item",
  },
  /**
   * A table: the button that inserts one, the menu of what to do in one and its name, the menus
   * of a row's and a column's commands, and each command as its entry reads.
   */
  table: {
    insert: "Insert table",
    menu: "Table",
    row: "Row",
    column: "Column",
    commands: {
      rowAbove: "Add row above",
      rowBelow: "Add row below",
      rowUp: "Move row up",
      rowDown: "Move row down",
      duplicateRow: "Duplicate row",
      deleteRow: "Delete row",
      columnLeft: "Add column to the left",
      columnRight: "Add column to the right",
      columnToLeft: "Move column left",
      columnToRight: "Move column right",
      alignLeft: "Align left",
      alignCenter: "Align center",
      alignRight: "Align right",
      resetAlign: "Reset column alignment",
      duplicateColumn: "Duplicate column",
      deleteColumn: "Delete column",
      sortAscending: "Sort by column (A to Z)",
      sortDescending: "Sort by column (Z to A)",
    } satisfies Record<TableCommand, string>,
  },
};
