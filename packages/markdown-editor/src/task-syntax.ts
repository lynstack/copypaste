import type {
  BlockContext,
  LeafBlock,
  LeafBlockParser,
  Line,
  MarkdownConfig,
} from "@lezer/markdown";

/** A task's box, the spaces after it, a heading's `#`s, then a space or the line's end. */
const TASK_HEADING = /^(\[[ xX]\][ \t]+)(#{1,6})(?=[ \t]|$)/;
/** How long a task's `[ ]` is. */
const BOX_LENGTH = 3;

/** The one line of a task whose text is a heading, as a task holding that heading. */
class TaskHeadingParser implements LeafBlockParser {
  // A heading is one line, so whatever the next is, it is another block's.
  nextLine(cx: BlockContext, _line: Line, leaf: LeafBlock) {
    return this.finish(cx, leaf);
  }

  finish(cx: BlockContext, leaf: LeafBlock) {
    const { start, content } = leaf;
    const [, box = "", marks = ""] = TASK_HEADING.exec(content) ?? [];
    const from = start + box.length;
    const textAt = box.length + marks.length;
    // A run of `#`s after a space can end a heading, as part of its markup.
    const trimmed = content.trimEnd().length;
    let closing = trimmed;
    while (content[closing - 1] === "#") closing--;
    const closes = closing > textAt && /[ \t]/.test(content.charAt(closing - 1));
    const text = content.slice(textAt, closes ? closing : undefined);
    const elements = [
      cx.elt("HeaderMark", from, start + textAt),
      ...cx.parser.parseInline(text, start + textAt),
      ...(closes ? [cx.elt("HeaderMark", start + closing, start + trimmed)] : []),
    ];
    const end = start + content.length;
    cx.addLeafElement(
      leaf,
      cx.elt("Task", start, end, [
        cx.elt("TaskMarker", start, start + BOX_LENGTH),
        cx.elt(`ATXHeading${marks.length}`, from, end, elements),
      ]),
    );
    return true;
  }
}

/**
 * A heading in a task, `- [ ] # Item`, as Obsidian reads it and the heading command writes it: in
 * GFM a task's text is a paragraph, whose `#` is a character. Goes with GFM's `TaskList`, which
 * parses every other task.
 */
export const TaskHeading: MarkdownConfig = {
  parseBlock: [
    {
      name: "TaskHeading",
      // A heading of its own line, which `---` under it doesn't make another of.
      before: "SetextHeading",
      leaf: (cx, leaf) =>
        cx.parentType().name === "ListItem" && TASK_HEADING.test(leaf.content)
          ? new TaskHeadingParser()
          : null,
    },
  ],
};
