"use client";

import { cva } from "@lynstack/class-recipe";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

/**
 * Opens by its height and fades in; closes the same way. Its one child is clipped while it moves
 * (`min-h-0`, clipped), so content below slides rather than jumps.
 */
export const reveal = cva({
  // One column no wider than it: content as wide as a long link still truncates and wraps.
  base: "grid grid-cols-[minmax(0,1fr)] [transition:grid-template-rows_200ms_ease-out,opacity_200ms_ease-out]",
  variants: {
    shown: { true: "grid-rows-[1fr] opacity-100", false: "grid-rows-[0fr] opacity-0" },
    // From nothing as it first shows, or already open (what the page showed as it loaded).
    appear: { true: "starting:grid-rows-[0fr] starting:opacity-0", false: "" },
  },
  defaultVariants: { appear: true },
});

/** The transitions and animations of its own that `element` runs right now; none: empty. */
function runningAnimations(element: HTMLElement): Animation[] {
  // Absent where nothing animates (jsdom); asking flushes styles, so a transition just started
  // by this render is among them.
  return element.getAnimations?.() ?? [];
}

/**
 * Shows `children` while `open`, opening and closing them with `reveal`'s motion; once closed
 * they leave the page. While closing they are inert. They leave at once, without the motion,
 * when nothing animates (reduced motion ends it at once, tests have none) or when they hold
 * focus, so `useFocusFallback` sees the focused element go and moves focus on.
 */
export function Reveal({
  open,
  appear = true,
  className,
  children,
}: {
  open: boolean;
  /**
   * Opens with the motion as it first shows; false for what was there as the page loaded. Once
   * closed, it opens with the motion again either way.
   */
  appear?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [present, setPresent] = useState(open);
  const [closedBefore, setClosedBefore] = useState(!open);
  if (!open && !closedBefore) setClosedBefore(true);
  // Opened again before it left, or for the first time: on the page in this same render.
  if (open && !present) setPresent(true);
  const ref = useRef<HTMLDivElement>(null);
  const closing = !open && present;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!closing || !element) return;
    const animations = runningAnimations(element);
    if (animations.length === 0 || element.contains(document.activeElement)) {
      setPresent(false);
      return;
    }
    // Finished or canceled (cut short, or reversed by opening again), it settled. Opened again
    // by then, the render that opened it set it present first, and that render sets it again.
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() =>
      setPresent(false),
    );
  }, [closing]);

  if (!present) return null;
  return (
    <div
      ref={ref}
      inert={closing}
      className={reveal({ shown: open, appear: appear || closedBefore, className })}
    >
      {/* Clipped a little past its edge, so a focus ring on a control at the edge still shows. */}
      <div className="min-h-0 overflow-clip [overflow-clip-margin:0.25rem]">{children}</div>
    </div>
  );
}
