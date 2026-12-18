import { syntaxHighlighting, syntaxTree } from "@codemirror/language";
import type { Range, Text } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { classHighlighter } from "@lezer/highlight";
import { codeBlockView } from "./code-blocks.ts";
import { revealChanged, revealed, syntaxShown } from "./reveal.ts";
import { selectedTable } from "./table-selection.ts";
import { tableDrawing } from "./table-view.ts";
import { taskClicks, taskDecorations } from "./task-boxes.ts";

/** Inline spans and the class that styles each. */
const SPANS: Record<string, string> = {
  StrongEmphasis: "cm-md-strong",
  Emphasis: "cm-md-em",
  Strikethrough: "cm-md-strike",
  InlineCode: "cm-md-code",
  Link: "cm-md-link",
  Autolink: "cm-md-link",
};

/**
 * An inline span's own marks, hidden unless the span is revealed: an autolink's `<` and `>`
 * too. A link hides its own (`decorate`), and a link definition stays as typed.
 */
const MARKUP = new Set(["EmphasisMark", "StrikethroughMark", "CodeMark", "LinkMark"]);

const hidden = Decoration.replace({});
const linkStyle = Decoration.mark({ class: "cm-md-link" });
const listMark = Decoration.mark({ class: "cm-md-list-mark" });
/** A bullet's marker, drawn as a dot over its character, which keeps its room. */
const bulletMark = Decoration.mark({ class: "cm-md-bullet" });
const quoteLine = Decoration.line({ class: "cm-md-quote" });
/** A quote's `>` off the caret: kept, so the text doesn't move, but not drawn. */
const transparent = Decoration.mark({ class: "cm-md-transparent" });
/** A table's line in Source mode: in a fixed-width font, so its pipes line up. */
const sourceTableLine = Decoration.line({ class: "cm-md-source-table" });
const ruleMark = Decoration.mark({ class: "cm-md-rule-mark" });

/** A thematic break, `---`, drawn as a rule across the line; one decoration draws them all. */
class Rule extends WidgetType {
  toDOM() {
    const rule = document.createElement("hr");
    rule.className = "cm-md-rule";
    return rule;
  }
}
const rule = Decoration.replace({ widget: new Rule() });
/** Each ATX heading's level, by its node's name, and the line style it takes. */
const HEADINGS = new Map(
  [1, 2, 3, 4, 5, 6].map((level) => [
    `ATXHeading${level}`,
    Decoration.line({ class: level <= 3 ? `cm-md-heading cm-md-h${level}` : "cm-md-heading" }),
  ]),
);
const spanStyles = new Map(
  Object.entries(SPANS).map(([name, className]) => [name, Decoration.mark({ class: className })]),
);

type Node = { from: number; to: number };
const key = (node: Node) => `${node.from}-${node.to}`;

/** Where a marker ends with the one space or tab after it, which hides along with it. */
function withSpace(doc: Text, to: number) {
  const next = doc.sliceString(to, to + 1);
  return next === " " || next === "\t" ? to + 1 : to;
}

/**
 * Styles the Markdown in view and hides each element's syntax unless it is revealed (`revealed`:
 * by the selection, never in Reading view, always in Source mode): an inline span, a link or an
 * escape by its own range, which reveals the spans inside it too, as a table's cell does those
 * in it; a heading and a thematic break by their line; a task's `- [ ]` and a bullet's marker
 * by their own range; a quote's `>` by itself and the space after it. Hidden, a bullet shows as
 * a dot, a break as a rule, and a quote's `>` keeps its room. Source mode draws a quote with no
 * bar, and each line of a table as typed, in a fixed-width font. Code blocks are
 * `codeBlockView`'s, tables drawn as grids `tableDrawing`'s.
 */
function decorate(view: EditorView): DecorationSet {
  const { state } = view;
  const { doc } = state;
  // Source mode draws no widget and no bar: a quote is its `>`, a table its pipes.
  const source = state.facet(syntaxShown) === "always";
  const out: Range<Decoration>[] = [];
  /** Inline elements whose syntax shows: revealed, inside one revealed, or never hidden. */
  const shown = new Set<string>();
  /** Whether a span or an escape shows: revealed, or inside a span shown. */
  const shows = (node: Node, parent: Node | null) =>
    revealed(state, node.from, node.to) || shown.has(key(parent ?? node));

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (ref) => {
        const { name } = ref;
        const node = ref.node;
        const parent = node.parent;
        // A reference link, `[text][label]`, would read as plain text with its brackets gone, and
        // the definition it points to too.
        const asTyped =
          name === "Image" ||
          name === "LinkReference" ||
          (name === "Link" && !node.getChild("URL"));
        if (asTyped) {
          shown.add(key(node));
          return;
        }
        const span = spanStyles.get(name);
        if (span) {
          out.push(span.range(node.from, node.to));
          if (shows(node, parent)) shown.add(key(node));
          // A link's text stays: its `[`, and all from its `]` to its end, address and title, go.
          else if (name === "Link") {
            const [open, close] = node.getChildren("LinkMark");
            if (open && close)
              out.push(hidden.range(open.from, open.to), hidden.range(close.from, node.to));
          }
          return;
        }
        if (name === "FencedCode") return false;
        // A cell the selection is in shows its text as typed, as the cell Obsidian edits.
        if (name === "TableCell") {
          if (revealed(state, node.from, node.to)) shown.add(key(node));
          return;
        }
        // A bare address is text drawn as a link; in a link or angle brackets, the span draws it.
        if (name === "URL" && !(parent && spanStyles.has(parent.name))) {
          out.push(linkStyle.range(node.from, node.to));
          return;
        }
        if (name === "Escape") {
          if (!shows(node, parent)) out.push(hidden.range(node.from, node.from + 1));
          return;
        }
        if (name === "ListMark") {
          const marker = node.nextSibling?.getChild("TaskMarker");
          if (marker) {
            if (revealed(state, node.from, marker.to)) out.push(listMark.range(node.from, node.to));
            else out.push(hidden.range(node.from, withSpace(doc, node.to)));
            return;
          }
          const bullet = parent?.parent?.name === "BulletList";
          const drawn = bullet && !revealed(state, node.from, node.to);
          out.push((drawn ? bulletMark : listMark).range(node.from, node.to));
          return;
        }
        if (name === "HorizontalRule") {
          const line = doc.lineAt(node.from);
          const typed = revealed(state, line.from, line.to);
          out.push((typed ? ruleMark : rule).range(node.from, node.to));
          return;
        }
        const heading = HEADINGS.get(name);
        if (heading) {
          out.push(heading.range(doc.lineAt(node.from).from));
          return;
        }
        // Only an ATX heading's opening `#` run starts its node: a closing run stays, and a
        // setext heading's underline is typed below its text.
        if (name === "HeaderMark" && node.from === parent?.from) {
          const line = doc.lineAt(node.from);
          if (!revealed(state, line.from, line.to)) {
            out.push(hidden.range(node.from, withSpace(doc, node.to)));
          }
          return;
        }
        if (name === "TaskMarker") {
          // A task's marker follows its list marker, where its range starts.
          const start = parent?.prevSibling?.from ?? node.from;
          if (!revealed(state, start, node.to)) {
            out.push(...taskDecorations(view, node.from, node.to, parent?.to ?? node.to));
          }
          return false;
        }
        if (name === "Table" && source) {
          const last = doc.lineAt(Math.min(node.to, to)).number;
          for (let n = doc.lineAt(Math.max(node.from, from)).number; n <= last; n++)
            out.push(sourceTableLine.range(doc.line(n).from));
          return false;
        }
        if (name === "QuoteMark") {
          if (!source) out.push(quoteLine.range(doc.lineAt(node.from).from));
          const end = withSpace(doc, node.to);
          const typed = revealed(state, node.from, end);
          out.push((typed ? listMark : transparent).range(node.from, end));
          return;
        }
        if (MARKUP.has(name) && parent?.name !== "Link" && parent && !shown.has(key(parent))) {
          out.push(hidden.range(node.from, node.to));
        }
      },
    });
  }
  return Decoration.set(out, true);
}

const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }

    update(update: ViewUpdate) {
      const reparsed = syntaxTree(update.startState) !== syntaxTree(update.state);
      if (update.docChanged || revealChanged(update) || update.viewportChanged || reparsed) {
        this.decorations = decorate(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const highlighting = syntaxHighlighting(classHighlighter);

/**
 * Formatted Markdown: its styles, the boxes that tick tasks, tables as grids, and code blocks,
 * their code highlighted with `tok-*` classes (`classHighlighter`).
 */
export const formattedMarkdown = [
  livePreview,
  taskClicks,
  codeBlockView,
  selectedTable,
  tableDrawing,
  highlighting,
];

/**
 * Markdown as typed, styled: what `formattedMarkdown` draws where every element is revealed
 * (`syntaxShown` "always"), with no task boxes and no table grids to draw.
 */
export const styledMarkdown = [livePreview, codeBlockView, highlighting];
