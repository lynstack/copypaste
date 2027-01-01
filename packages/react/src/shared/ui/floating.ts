/**
 * The stacking layer of what the app floats over the page itself: below gom's own overlays, whose
 * layers are gom's.
 */
export const OVERLAY_LAYER = "z-50";

/** The surface of a panel of the app's own that floats under a button, as gom's popover's is. */
export const FLOATING_PANEL =
  "max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover p-1.5 text-sm text-popover-foreground shadow-float outline-none";

/** A field's type size: 16 px on touch screens, where iOS zooms into a field with smaller text. */
export const fieldText = "text-sm pointer-coarse:text-base";
