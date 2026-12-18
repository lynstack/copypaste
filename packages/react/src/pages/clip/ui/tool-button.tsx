"use client";

import type { ReactNode } from "react";
import { Button } from "#/shared/ui";
import { useShortcut } from "./use-shortcut";

export type Size = "icon-xs" | "icon";

/** Whether there is an edit to undo, and one undone to redo (`useHistory`). */
export type History = { canUndo: boolean; canRedo: boolean };

// A press keeps focus in the text, so the selection it applies to stays, and on a phone the
// keyboard stays open.
export const KEEPS_FOCUS = {
  onPointerDown: (event: { preventDefault: () => void }) => event.preventDefault(),
  onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
};

/** At the text's size, as other toolbars draw them, in a button sized to the row. */
export const sized = (icon: ReactNode) => <span className="flex text-base">{icon}</span>;

/**
 * A button of the toolbar named `label`, with its shortcut `keys` in its tooltip, that shows as
 * pressed where `pressed` is given and true.
 */
export function ToolButton({
  label,
  keys,
  pressed,
  disabled = false,
  icon,
  size,
  onPress,
}: {
  label: string;
  keys: string;
  pressed?: boolean;
  /** Nothing for it to do now: it reads as disabled and stays reachable, as a toolbar's do. */
  disabled?: boolean;
  icon: ReactNode;
  size: Size;
  onPress: () => void;
}) {
  const shortcut = useShortcut(keys);
  return (
    // The tooltip sits on a wrapper: on the button, a screen reader would read its name twice.
    // A press on a disabled button lands on the wrapper, which keeps focus in the text too.
    <span title={`${label} (${shortcut.words})`} className="flex" {...KEEPS_FOCUS}>
      <Button
        variant="ghost"
        size={size}
        aria-pressed={pressed}
        aria-disabled={disabled || undefined}
        aria-label={label}
        aria-keyshortcuts={shortcut.aria}
        {...KEEPS_FOCUS}
        onClick={disabled ? undefined : onPress}
      >
        {sized(icon)}
      </Button>
    </span>
  );
}
