import { cva } from "@lynstack/class-recipe";
import { CONTROL_HEIGHT } from "#/shared/ui";

// The clip page's layout, which the skeleton takes too, so the clip drops in without a shift.

/** The page: the header's band across it, the strips under the band, then `CLIP_CONTENT`. */
export const workspace = cva({
  base: "relative flex flex-1 flex-col",
  // Room under the content for the bottom bar below `lg`, so it never covers the last of it.
  // `--bottom-bar` is the bar's height, which what sticks to the screen's bottom stays above: 0
  // while `data-keyboard` hides the bar. The room under the content stays, so nothing moves.
  variants: {
    bottomBar: {
      true: `pb-24 [--bottom-bar:calc(3.5rem+1px+max(0.5rem,env(safe-area-inset-bottom)))] data-keyboard:[--bottom-bar:0px] lg:pb-6 lg:[--bottom-bar:0px]`,
      false: "pb-4 [--bottom-bar:0px] sm:pb-6",
    },
  },
});

/**
 * The band across the page's full width that holds the clip's name and status, and from `lg` its
 * settings, expiry and sharing.
 */
export const CLIP_HEADER = "border-b border-border bg-card";

/**
 * The band's content, in the page's width, one line of a set height, so a status or a button that
 * comes or goes moves nothing under it.
 */
export const CLIP_HEADER_BODY = "page-width flex h-13 items-center gap-3 lg:h-15";

/** The clip's name, cut short as it must, then its marks and status. */
export const CLIP_HEADER_LINE = "flex min-w-0 flex-1 items-center gap-2 sm:gap-3";

/**
 * At the band's end from `lg`, never cut short: the clip's settings, its expiry, a rule, then
 * sharing and More.
 */
export const CLIP_HEADER_ACTIONS = "flex shrink-0 items-center gap-2";

/** The clip's name, on one line: as much as fits (`CLIP_NAME_TEXT`), never pushing its status. */
export const CLIP_NAME = "min-w-0 text-lg font-semibold tracking-tight lg:text-xl";

/** The name's text, cut short with an ellipsis where the line has no room for it all. */
export const CLIP_NAME_TEXT = "block truncate";

/** Under the header and its strips: the text, across the page's width. */
export const CLIP_CONTENT = "page-width flex flex-col gap-4 pt-4 sm:pt-6";

/**
 * The least room the text keeps, a place to type in even while empty. Past it the text is as
 * tall as it is long, and the page scrolls it.
 * `svh`, not `dvh`: it doesn't jump as a phone's browser bars show and hide while the page scrolls.
 */
export const EDITOR_MIN_HEIGHT = "min-h-[50svh]";

/**
 * The row on top of the text's card: the formats, the switch to Source mode, Copy and Attach.
 * It stays at the screen's top while the page scrolls a long text under it.
 */
export const TEXT_TOOLBAR =
  "sticky top-0 z-20 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-t-2xl border-b border-border bg-card px-2 py-1.5";

/**
 * What stays at the screen's bottom while the page scrolls a long text: the line under the text
 * (`TEXT_FOOTER`), above the bottom bar (`--bottom-bar`), with what floats over the text's
 * bottom left. Not `pinned` while a row over a touch keyboard takes the screen's bottom.
 */
export const textDock = cva({
  base: "z-10 bg-card last:rounded-b-2xl",
  variants: { pinned: { true: "sticky bottom-(--bottom-bar)", false: "relative" } },
});

/**
 * The line under the text, on one line of a set height, so what comes and goes on it (the save's
 * state, checking for changes) never moves the files below.
 */
export const TEXT_FOOTER = `flex ${CONTROL_HEIGHT.xs} items-center gap-3 border-t border-border px-3 text-xs text-muted-foreground`;

/**
 * The bar along the bottom of the screen below `lg`, `--bottom-bar` tall: sharing, and the
 * button of the settings' sheet. Hidden while a phone's keyboard is open (`data-keyboard`
 * on the page, `workspace`), whose room the text needs more.
 */
export const BOTTOM_BAR =
  "fixed inset-x-0 bottom-0 z-40 box-border flex h-(--bottom-bar) gap-2 border-t border-border bg-background px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden in-data-keyboard:hidden";
