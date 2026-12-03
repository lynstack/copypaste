import { cva } from "@lynstack/class-recipe";
import { CONTROL_HEIGHT } from "#/shared/ui";

// The clip page's layout, which the skeleton takes too, so the clip drops in without a shift.

/** The page: the header's band across it, the strips under the band, then `CLIP_CONTENT`. */
export const workspace = cva({
  base: "relative flex flex-1 flex-col",
  // Room under the content for the bottom bar below `lg`, so it never covers the last of it.
  variants: { bottomBar: { true: "pb-24 lg:pb-6", false: "pb-4 sm:pb-6" } },
});

/** The band across the page's full width that holds the clip's name and status. */
export const CLIP_HEADER = "border-b border-border bg-card";

/** The band's content, in the page's width. */
export const CLIP_HEADER_BODY = "page-width py-4 sm:py-5";

/** The clip's name, its status pills after it, so it wraps alike in the skeleton. */
export const CLIP_NAME =
  "min-w-0 text-2xl font-bold tracking-tight wrap-anywhere sm:text-[1.75rem]";

/**
 * Below `lg`, the row of chips under the name: the status at the start, the expiry and the
 * panel's button at the end. One line of one height, whatever it shows, so a status that changes
 * moves nothing under it, and its words never push the expiry and the button.
 */
export const CHIP_ROW = `mt-3 flex ${CONTROL_HEIGHT.chip} items-center gap-2`;

/** Under the header and its strips: the text and, from `lg`, the panel beside it. */
export const CLIP_CONTENT = "page-width flex flex-col gap-4 pt-4 sm:pt-6";

/**
 * The text's height, which the person drags taller or shorter; the editor scrolls its text.
 * `svh`, not `dvh`: it doesn't jump as a phone's browser bars show and hide while the page scrolls.
 */
export const EDITOR_HEIGHT = "h-[55svh] min-h-[35svh]";

/**
 * The line under the text: as tall as the link button that shows while the caret is on a link,
 * and on one line, so the button never moves the files below.
 */
export const TEXT_FOOTER = `flex ${CONTROL_HEIGHT.xs} items-center gap-3 border-t border-border px-3 text-xs text-muted-foreground`;

/** The bar along the bottom of the screen below `lg`, where the panel holds no link. */
export const BOTTOM_BAR =
  "fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-border bg-background px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden";
