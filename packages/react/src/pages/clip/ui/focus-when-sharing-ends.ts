"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";

/**
 * Gives focus to the text when the clip ends (burned or deleted) while Copy link, Share, the
 * header's expiry button or a panel of theirs held it: they leave with the clip's link, and focus
 * would drop to the body. Only on that change, so a page that opens ended doesn't take focus.
 */
export function useFocusWhenSharingEnds(
  sharing: boolean,
  editorRef: RefObject<HTMLElement | null>,
) {
  const wasSharing = useRef(sharing);
  // A layout effect, so focus moves before the browser paints the page without them.
  useLayoutEffect(() => {
    const ended = wasSharing.current && !sharing;
    wasSharing.current = sharing;
    if (ended && document.activeElement === document.body) editorRef.current?.focus();
  }, [sharing, editorRef]);
}
