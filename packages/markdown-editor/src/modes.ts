import type { Extension } from "@codemirror/state";
import { linkClicks } from "./links.ts";
import { formattedMarkdown, styledMarkdown } from "./live-preview.ts";
import { markdownKeys, textKeys } from "./markdown-keys.ts";
import { syntaxShown } from "./reveal.ts";

/**
 * How an editor shows Markdown, as Obsidian's views of a note do:
 * - `live`, its Live Preview: formatted, an element's syntax shown while the selection touches it;
 * - `source`, its Source mode: every character as typed, styled, with no widgets and no grids;
 * - `reading`, its Reading view: formatted, no syntax ever shown; for text that is read-only.
 */
export const VIEW_MODES = ["live", "source", "reading"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

const MODES: Record<ViewMode, Extension> = {
  live: [formattedMarkdown, linkClicks, markdownKeys],
  // A table is lines of text there, edited as any other.
  source: [syntaxShown.of("always"), styledMarkdown, linkClicks, textKeys],
  // Nothing to type, so no keys: only what is drawn, and the presses it takes.
  reading: [syntaxShown.of("never"), formattedMarkdown, linkClicks],
};

/**
 * What draws Markdown in `mode`, the keys that work in it and the presses that open its links
 * (`linkClicks`), over `markdownSyntax`.
 */
export const markdownMode = (mode: ViewMode): Extension => MODES[mode];
