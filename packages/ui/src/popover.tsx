"use client";

import { cx } from "@lynstack/class-recipe";
import { Popover as GomPopover } from "@lynstack/gom-react/popover";
import type { ReactElement, ReactNode } from "react";

/**
 * gom's Popover around the app's own box: the box sets its width and its padding. The panel is
 * drawn at the end of the document, so nothing in it is inside the form or frame of its button.
 */
export function Popover({
  button,
  trigger,
  triggerClassName,
  triggerLabel,
  className,
  children,
  open,
  onOpenChange,
  initialFocusEl,
  ...props
}: {
  /** A button of its own, in place of the one made from `trigger` and `triggerClassName`. */
  button?: ReactElement;
  trigger?: ReactNode;
  triggerClassName?: string;
  /**
   * The button's name where what it shows doesn't name it (an icon alone, a code): starting with
   * any words it shows, as a voice command names what it sees.
   */
  triggerLabel?: string;
  /** The panel's name for screen readers. */
  label: string;
  /** Which edge of the button the panel lines up with. */
  align?: "start" | "end";
  /** Which side of the button the panel opens on: above it for a bar at the bottom. */
  side?: "bottom" | "top";
  /** The panel's classes, e.g. its width. */
  className?: string;
  /** Set to control it, e.g. to close it from outside; left out, it opens and closes itself. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Sees Escape before the panel closes on it; its `preventDefault` keeps the panel open. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** The control that takes focus as the panel opens; null, or left out: its first. */
  initialFocusEl?: () => HTMLElement | null;
  children: ReactNode;
}) {
  const box = {
    ...props,
    trigger: button ?? (
      <button type="button" className={triggerClassName} aria-label={triggerLabel}>
        {trigger}
      </button>
    ),
    initialFocus: initialFocusEl,
    arrow: false,
    padding: "none",
    size: "fit",
    children: <div className={cx("p-1.5 text-sm", className)}>{children}</div>,
  } as const;
  return open === undefined ? (
    <GomPopover {...box} onOpenChange={onOpenChange} />
  ) : (
    <GomPopover {...box} open={open} onOpenChange={(next) => onOpenChange?.(next)} />
  );
}
