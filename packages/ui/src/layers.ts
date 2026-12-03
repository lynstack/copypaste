/**
 * The stacking layer of what floats over the page: popovers, sheets and their backdrops; toasts
 * take `NOTICE_LAYER`, above it. Ark's (zag's) positioners and backdrops set no z-index, so each
 * takes this one.
 */
export const OVERLAY_LAYER = "z-50";

/**
 * Notices', above `OVERLAY_LAYER`: one raised while a popover is open shows over it, not under it
 * until it closes. A modal holds them in its own flow instead (`Notices`' `inside`).
 */
export const NOTICE_LAYER = "z-60";
