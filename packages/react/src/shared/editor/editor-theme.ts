import { EditorView } from "@codemirror/view";

const mono = "var(--ui-font-mono, ui-monospace, monospace)";
const blockGap = "0.375rem";
/** The smallest touch target every screen keeps to (docs/interface.md). */
const gapTarget = "44px";
const blockRadius = `0.5rem calc(0.5rem + ${blockGap})`;
/** How long another device's name stays beside its caret after the caret moves. */
export const PEER_LABEL_SHOWN_MS = 2_000;

/** Colors and type from the design tokens in globals.css, so they follow the theme shown. */
export const editorTheme = EditorView.theme({
  "&": { height: "100%", color: "var(--foreground)", backgroundColor: "transparent" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "inherit", overflow: "auto" },
  ".cm-content": { padding: "1rem", minHeight: "100%", caretColor: "var(--foreground)" },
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
    borderTop: `${blockGap} solid transparent`,
    paddingTop: "0.5rem",
    backgroundClip: "padding-box",
    borderTopLeftRadius: blockRadius,
    borderTopRightRadius: blockRadius,
  },
  ".cm-md-block-end": {
    borderBottom: `${blockGap} solid transparent`,
    paddingBottom: "0.5rem",
    backgroundClip: "padding-box",
    borderBottomLeftRadius: blockRadius,
    borderBottomRightRadius: blockRadius,
  },
  // Its tap target spans the gaps beside it and, to reach 44 px, the edges of the boxes around it,
  // as a gap cursor's does, while the room itself stays a line tall.
  ".cm-md-gap": { position: "relative", cursor: "text" },
  ".cm-md-gap::before": {
    content: '""',
    position: "absolute",
    insetInline: "0",
    top: "50%",
    height: `max(100% + 2 * ${blockGap}, ${gapTarget})`,
    transform: "translateY(-50%)",
  },
  ".cm-md-quote": { borderLeft: "3px solid var(--input)", paddingLeft: "0.75rem" },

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
