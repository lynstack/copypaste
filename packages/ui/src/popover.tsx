"use client";

import { Popover as ArkPopover } from "@ark-ui/react/popover";
import { Portal } from "@ark-ui/react/portal";
import { cx } from "@lynstack/class-recipe";
import type { ReactNode } from "react";
import { FLOATING_PANEL } from "./floating-panel.ts";
import { OVERLAY_LAYER } from "./layers.ts";

// Ark (zag) places the panel and closes it on Escape or a press outside, returning focus to the
// button.

/** A button that shows a panel under (or over) it: a non-modal popover, not an ARIA menu. */
export function Popover({
  trigger,
  triggerClassName,
  triggerLabel,
  label,
  align = "start",
  side = "bottom",
  portal = false,
  className,
  open,
  onOpenChange,
  onEscapeKeyDown,
  initialFocusEl,
  children,
}: {
  /** What the button shows. */
  trigger: ReactNode;
  triggerClassName: string;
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
  /** Renders the panel at the end of the page, out of a fixed bar's layer that would cap it. */
  portal?: boolean;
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
  const positioner = (
    <ArkPopover.Positioner className={OVERLAY_LAYER}>
      <ArkPopover.Content aria-label={label} className={cx(FLOATING_PANEL, className)}>
        {children}
      </ArkPopover.Content>
    </ArkPopover.Positioner>
  );
  return (
    <ArkPopover.Root
      lazyMount
      unmountOnExit
      open={open}
      positioning={{ placement: `${side}-${align}`, gutter: 6 }}
      onOpenChange={(details) => onOpenChange?.(details.open)}
      onEscapeKeyDown={onEscapeKeyDown}
      initialFocusEl={initialFocusEl}
    >
      <ArkPopover.Trigger className={triggerClassName} aria-label={triggerLabel}>
        {trigger}
      </ArkPopover.Trigger>
      {portal ? <Portal>{positioner}</Portal> : positioner}
    </ArkPopover.Root>
  );
}
