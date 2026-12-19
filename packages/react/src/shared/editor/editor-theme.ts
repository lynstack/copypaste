import { EditorView } from "@codemirror/view";

const mono = "var(--ui-font-mono, ui-monospace, monospace)";
const blockGap = "0.375rem";
/** The smallest touch target every screen keeps to (docs/interface.md). */
const tapTarget = "44px";
/** A table cell's padding, both sides together, which a column's width counts (`--md-cell-pad`). */
const cellPad = "1rem";
const blockRadius = `0.5rem calc(0.5rem + ${blockGap})`;
/** How long another device's name stays beside its caret after the caret moves. */
export const PEER_LABEL_SHOWN_MS = 2_000;

/** Colors and type from the design tokens in globals.css, so they follow the theme shown. */
export const editorTheme = EditorView.theme({
  // As tall as its text, and never shorter than the room its parent keeps for it: the page
  // scrolls the text, not the editor.
  "&": { minHeight: "inherit", color: "var(--foreground)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "inherit", minHeight: "inherit" },
  ".cm-content": {
    padding: "1rem",
    minHeight: "inherit",
    caretColor: "var(--foreground)",
    "--md-cell-pad": cellPad,
  },
  ".cm-line": { padding: "0" },
  ".cm-placeholder": { color: "var(--muted-foreground)" },

  ".cm-md-strong": { fontWeight: "600" },
  ".cm-md-em": { fontStyle: "italic" },
  ".cm-md-strike": { textDecoration: "line-through" },
  ".cm-md-link": { color: "var(--primary)", textDecoration: "underline" },
  ".cm-md-code": {
    fontFamily: mono,
    fontSize: "0.9em",
    backgroundColor: "var(--muted)",
    borderRadius: "0.25rem",
    padding: "0.1em 0.3em",
  },
  ".cm-md-block": {
    fontFamily: mono,
    fontSize: "0.9em",
    backgroundColor: "var(--muted)",
    paddingInline: "0.75rem",
  },
  // A transparent border, not a margin, sets a block off from the text around it: CodeMirror
  // measures line heights without margins. The radii's vertical part spans the border too.
  ".cm-md-block-start": {
    position: "relative",
    borderTop: `${blockGap} solid transparent`,
    backgroundClip: "padding-box",
    borderTopLeftRadius: blockRadius,
    borderTopRightRadius: blockRadius,
  },
  ".cm-md-block-end": {
    borderBottom: `${blockGap} solid transparent`,
    backgroundClip: "padding-box",
    borderBottomLeftRadius: blockRadius,
    borderBottomRightRadius: blockRadius,
  },
  // The marker's room, kept while hidden, makes up the rest of the gap after the bar.
  ".cm-md-quote": { borderLeft: "3px solid var(--input)", paddingLeft: "0.25rem" },

  // Another device's caret: a line in its color, with its name beside it for a moment after it
  // moves.
  ".cm-peer-selection": {
    backgroundColor: "color-mix(in oklch, var(--peer-color) 25%, transparent)",
  },
  ".cm-peer-caret": {
    position: "relative",
    marginInline: "-1px",
    borderLeft: "2px solid var(--peer-color)",
    pointerEvents: "none",
  },
  ".cm-peer-caret::after": {
    content: "attr(data-label)",
    position: "absolute",
    bottom: "100%",
    left: "-2px",
    zIndex: "1",
    padding: "0 0.25rem",
    borderRadius: "0.25rem 0.25rem 0.25rem 0",
    border: "1px solid var(--peer-color)",
    backgroundColor: "var(--card)",
    color: "var(--card-foreground)",
    fontFamily: "var(--ui-font-sans, ui-sans-serif, system-ui, sans-serif)",
    fontSize: "0.75rem",
    lineHeight: "1rem",
    whiteSpace: "nowrap",
    animation: `cm-peer-label-hide 0.2s ${PEER_LABEL_SHOWN_MS}ms forwards`,
  },
  // The text's top padding is shorter than the name, so on the first line it goes below.
  ".cm-content > .cm-line:first-child .cm-peer-caret::after": {
    bottom: "auto",
    top: "100%",
    borderRadius: "0 0.25rem 0.25rem 0.25rem",
  },
  "@keyframes cm-peer-label-hide": { to: { opacity: "0", visibility: "hidden" } },
  "@media (prefers-reduced-motion: reduce)": {
    ".cm-peer-caret::after": { animationDuration: "0s" },
  },
  ".cm-md-list-mark": { color: "var(--muted-foreground)" },
  // A bullet's character keeps its room, so the text doesn't move as the caret reaches it.
  ".cm-md-bullet": { color: "transparent", position: "relative" },
  ".cm-md-bullet::after": {
    content: '""',
    position: "absolute",
    left: "50%",
    top: "50%",
    width: "0.3em",
    height: "0.3em",
    borderRadius: "50%",
    backgroundColor: "var(--muted-foreground)",
    transform: "translate(-50%, -50%)",
  },
  ".cm-md-transparent": { color: "transparent" },
  ".cm-md-rule": {
    display: "inline-block",
    width: "100%",
    margin: "0",
    border: "none",
    borderTop: "1px solid var(--border)",
    verticalAlign: "middle",
  },
  ".cm-md-rule-mark": { color: "var(--muted-foreground)" },
  ".cm-md-code-flair": {
    position: "absolute",
    top: "0.375rem",
    right: "0.375rem",
    padding: "0 0.25rem",
    border: "none",
    borderRadius: "0.25rem",
    background: "none",
    color: "var(--muted-foreground)",
    fontFamily: "inherit",
    fontSize: "0.75rem",
    lineHeight: "1.5",
    cursor: "pointer",
  },
  ".cm-md-code-flair:hover": { color: "var(--foreground)" },
  // Its tap target reaches the smallest every screen keeps to (docs/interface.md).
  ".cm-md-code-flair::before": {
    content: '""',
    position: "absolute",
    left: "50%",
    top: "50%",
    width: `max(100%, ${tapTarget})`,
    height: `max(100%, ${tapTarget})`,
    transform: "translate(-50%, -50%)",
  },
  // Code's highlighting, in a code block only: Markdown's own nodes take `tok-*` classes too.
  ".cm-md-block .tok-keyword, .cm-md-block .tok-operatorKeyword": { color: "var(--primary)" },
  ".cm-md-block .tok-string, .cm-md-block .tok-string2": { color: "var(--success-foreground)" },
  ".cm-md-block .tok-number, .cm-md-block .tok-bool, .cm-md-block .tok-atom": {
    color: "var(--warning-foreground)",
  },
  ".cm-md-block .tok-typeName, .cm-md-block .tok-className, .cm-md-block .tok-tagName": {
    color: "var(--destructive)",
  },
  ".cm-md-block .tok-comment": { color: "var(--muted-foreground)", fontStyle: "italic" },
  ".cm-md-code-flair-icon": {
    width: "1.25em",
    height: "1.25em",
    verticalAlign: "middle",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "2",
    strokeLinecap: "round",
    strokeLinejoin: "round",
  },
  // A table's rows are grids of the columns their table gives them all, as wide together as
  // their text asks, their cells boxes that wrap their text.
  ".cm-md-table-row": {
    display: "grid",
    gridTemplateColumns: "var(--md-columns)",
    position: "relative",
    boxSizing: "border-box",
    maxWidth: `calc(var(--md-width) * 1ch + var(--md-column-count) * (${cellPad} + 1px) + 1px)`,
    borderInline: "1px solid var(--border)",
    borderBottom: "1px solid var(--border)",
  },
  // What a row holds before its cells (a quote's marker, its first pipe) stays out of the grid's
  // columns. What stands for anything hidden, there or at a cell's end (CodeMirror's bare span),
  // is not drawn at all: CodeMirror would read a click beside a cell's text as one past the pipe.
  // The buffers CodeMirror puts around it stay drawn: the caret typed beside one would jump to
  // the next cell if the browser had nowhere to keep it.
  ".cm-md-table-row > :not(.cm-md-cell)": { position: "absolute" },
  ".cm-md-table-row > span:not(.cm-md-cell), .cm-md-cell > span:not([class])": {
    display: "none",
  },
  ".cm-md-table-head": {
    backgroundColor: "var(--muted)",
    borderTop: "1px solid var(--border)",
    borderTopLeftRadius: "0.375rem",
    borderTopRightRadius: "0.375rem",
  },
  ".cm-md-table-last": {
    borderBottomLeftRadius: "0.375rem",
    borderBottomRightRadius: "0.375rem",
  },
  ".cm-md-table-selected": {
    backgroundColor: "color-mix(in oklch, var(--primary) 15%, transparent)",
  },
  ".cm-md-cell": {
    padding: `0.25rem calc(${cellPad} / 2)`,
    minWidth: "0",
    minHeight: "1lh",
    overflowWrap: "anywhere",
    // An empty cell's spaces keep their width, for the caret among them, and hang at its end.
    whiteSpace: "pre-wrap",
  },
  // On the cells, not the row: a bold row's `ch` is wider, and its columns with it.
  ".cm-md-table-head .cm-md-cell": { fontWeight: "600" },
  ".cm-md-cell ~ .cm-md-cell": { borderInlineStart: "1px solid var(--border)" },
  ".cm-md-cell-left": { textAlign: "left" },
  ".cm-md-cell-center": { textAlign: "center" },
  ".cm-md-cell-right": { textAlign: "right" },
  // The delimiter row takes no room: its line stays, for the text's lines to count it.
  ".cm-md-table-divider": { height: "0", overflow: "hidden" },
  // A table as typed, in Source mode: a fixed-width font lines its pipes up, as in Obsidian.
  ".cm-md-source-table": { fontFamily: mono, fontSize: "0.875em" },
  ".cm-md-table-typed": { color: "var(--muted-foreground)" },
  ".cm-md-heading": { fontWeight: "700", letterSpacing: "-0.01em" },
  ".cm-md-h1": { fontSize: "1.5em", lineHeight: "1.3" },
  ".cm-md-h2": { fontSize: "1.25em", lineHeight: "1.35" },
  ".cm-md-h3": { fontSize: "1.1em" },
  ".cm-md-task": {
    width: "1em",
    height: "1em",
    margin: "0 0.35em 0 0",
    verticalAlign: "-0.125em",
    accentColor: "var(--primary)",
    cursor: "pointer",
  },
  ".cm-md-done": { color: "var(--muted-foreground)", textDecoration: "line-through" },
});
