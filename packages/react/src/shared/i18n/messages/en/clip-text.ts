import { size } from "./format";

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
  openLink: (site: string) => `Open ${site}`,
  view: "Text view",
  formatted: "Formatted",
  raw: "Raw text",
  formatting: "Formatting",
  /** Each format's name, as its button reads. */
  formats: {
    bold: "Bold",
    italic: "Italic",
    strike: "Strikethrough",
    code: "Inline code",
    heading: "Heading",
    quote: "Quote",
    bulletList: "Bulleted list",
    orderedList: "Numbered list",
    taskList: "To-do list",
    link: "Link",
    codeBlock: "Code block",
  },
};
