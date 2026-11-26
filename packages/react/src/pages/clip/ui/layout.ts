import { cva } from "@lynstack/class-recipe";
import { CONTROL_HEIGHT } from "#/shared/ui";

// The clip page's layout, which the skeleton takes too, so the clip drops in without a shift.

export const workspace = cva({
  base: "page-width relative flex flex-1 flex-col gap-3 pt-4 sm:pt-6 sm:pb-6",
  // Room under the content for the phone's bottom bar, so it never covers the last of it.
  variants: { bottomBar: { true: "pb-24", false: "pb-4" } },
});

/** The clip's name in the top bar, so it wraps alike in the skeleton. */
export const CLIP_NAME = "mr-auto min-w-0 font-mono text-lg wrap-anywhere sm:text-xl";

/**
 * The status line. As tall as an extra-small control, so a failed save's Retry and the devices
 * button fit without the line growing when they show.
 */
export const STATUS_LINE = `flex ${CONTROL_HEIGHT.xs} flex-wrap items-center gap-2`;

/**
 * The line under the text: as tall as the link button that shows while the caret is on a link,
 * and on one line, so the button never moves the files below.
 */
export const TEXT_FOOTER = `flex ${CONTROL_HEIGHT.xs} items-center gap-3 border-t border-border px-3 text-xs text-muted-foreground`;

/** The bar along the bottom of a phone's screen. */
export const BOTTOM_BAR =
  "fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-border bg-background px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:hidden";
