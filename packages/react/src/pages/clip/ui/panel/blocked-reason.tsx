"use client";

import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { useEffectEvent, useLayoutEffect, useState } from "react";

/**
 * Why a control can't be used right now (`reason`), shown in its place. A form or confirm the
 * control had open (`open`) closes for good when the reason arrives (`close`, after the render, as
 * the page may hold what is open), and the focus it held goes to the reason, never to the page's
 * body.
 */
export function useBlockedReason(reason: string | null, open: boolean, close: () => void) {
  const [shownReason, setShownReason] = useState(reason);
  /** The form closed because the control stopped being usable: focus goes to why. */
  const [reasonTakesFocus, setReasonTakesFocus] = useState(false);
  // Closed for good, not hidden: reopened later, the form would take focus from wherever it is.
  if (reason !== shownReason) {
    setShownReason(reason);
    if (reason && open) setReasonTakesFocus(true);
  }
  const closeBlocked = useEffectEvent(close);
  const closes = Boolean(reason) && open;
  useLayoutEffect(() => {
    if (closes) closeBlocked();
  }, [closes]);
  return {
    /** Forgets a pending focus move, when the user opens something else first. */
    clear: () => setReasonTakesFocus(false),
    element: reason && (
      <span
        tabIndex={-1}
        ref={(element) => {
          // Only focus the form took with it, never focus the user has elsewhere.
          if (!element || !reasonTakesFocus) return;
          if (document.activeElement === document.body) element.focus();
          setReasonTakesFocus(false);
        }}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground outline-none"
      >
        <LockIcon className="size-3.5" />
        {reason}
      </span>
    ),
  };
}
