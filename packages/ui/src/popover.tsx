"use client";

import { cx } from "@lynstack/class-recipe";
import { Popover as GomPopover } from "@lynstack/gom-react/popover";
import type { ReactElement, ReactNode } from "react";

/** gom's Popover around the app's own box: the box sets its width and its padding. */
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
  triggerLabel?: string;
  label: string;
  align?: "start" | "end";
  side?: "bottom" | "top";
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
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
