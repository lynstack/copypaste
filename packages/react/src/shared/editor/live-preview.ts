import { syntaxTree } from "@codemirror/language";
import type { EditorSelection, Range } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";

/** Inline spans and the class that styles each. */
const SPANS: Record<string, string> = {
  StrongEmphasis: "cm-md-strong",
  Emphasis: "cm-md-em",
  Strikethrough: "cm-md-strike",
  InlineCode: "cm-md-code",
  Link: "cm-md-link",
  Autolink: "cm-md-link",
};

/** Syntax that disappears while the caret is outside the span or block holding it. */
const MARKUP = new Set(["EmphasisMark", "StrikethroughMark", "CodeMark", "CodeInfo", "LinkMark"]);
/** Parts of `[text](url "title")` hidden with its brackets. */
const LINK_TARGET = new Set(["URL", "LinkTitle"]);

const hidden = Decoration.replace({});
const linkStyle = Decoration.mark({ class: "cm-md-link" });
const listMark = Decoration.mark({ class: "cm-md-list-mark" });
const quoteLine = Decoration.line({ class: "cm-md-quote" });
const spanStyles = new Map(
  Object.entries(SPANS).map(([name, className]) => [name, Decoration.mark({ class: className })]),
);

/** Whether the caret or a selection is inside `[from, to]`; a caret on either edge isn't. */
function touches(selection: EditorSelection, from: number, to: number) {
  return selection.ranges.some((r) =>
    r.empty ? r.head > from && r.head < to : r.from < to && r.to > from,
  );
}

/** Whether a caret or a selection is on any line from `from` to `to`. */
function onLines(view: EditorView, from: number, to: number) {
  const { doc, selection } = view.state;
  const start = doc.lineAt(from).from;
  const end = doc.lineAt(to).to;
  return selection.ranges.some((r) => r.from <= end && r.to >= start);
}

/** Styles the Markdown in view and hides its markup wherever the caret isn't. */
function decorate(view: EditorView): DecorationSet {
  const { state } = view;
  const { selection, doc } = state;
  const out: Range<Decoration>[] = [];
  /** Spans and blocks whose markup stays visible: the caret is in them, or it isn't markup. */
  const open = new Set<string>();
  const key = (node: { from: number; to: number }) => `${node.from}-${node.to}`;

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const { name } = node;
        // A reference link, `[text][label]`, would read as plain words with its brackets gone.
        if (name === "Image" || (name === "Link" && !node.node.getChild("URL"))) {
          open.add(key(node));
          return;
        }
        const span = spanStyles.get(name);
        if (span && node.to > node.from) {
          out.push(span.range(node.from, node.to));
          if (touches(selection, node.from, node.to)) open.add(key(node));
          return;
        }
        // Code blocks are drawn by `codeBlockView`; nothing inside one is Markdown.
        if (name === "FencedCode") return false;
        if (name === "URL" && node.node.parent?.name !== "Link") {
          out.push(linkStyle.range(node.from, node.to));
          return;
        }
        if (name === "ListMark") {
          out.push(listMark.range(node.from, node.to));
          return;
        }
        if (name === "QuoteMark") {
          const line = doc.lineAt(node.from);
          out.push(quoteLine.range(line.from));
          const end = doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
          if (!onLines(view, node.from, node.to)) out.push(hidden.range(node.from, end));
          return;
        }
        const parent = node.node.parent;
        const hides = MARKUP.has(name) || (LINK_TARGET.has(name) && parent?.name === "Link");
        if (hides && parent && !open.has(key(parent)) && node.to > node.from) {
          out.push(hidden.range(node.from, node.to));
        }
      },
    });
  }
  return Decoration.set(out, true);
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }

    update(update: ViewUpdate) {
      const reparsed = syntaxTree(update.startState) !== syntaxTree(update.state);
      if (update.docChanged || update.selectionSet || update.viewportChanged || reparsed) {
        this.decorations = decorate(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
