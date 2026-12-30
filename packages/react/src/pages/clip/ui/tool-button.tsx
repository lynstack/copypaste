"use client";

import type { ReactNode } from "react";
import { IconButton, ToggleButton } from "#/shared/ui";
import { useShortcut } from "./use-shortcut";

/** In the text's toolbar, or in the row over a phone's keyboard, 44 px there. */
export type Size = "xs" | "md";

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
  const common = {
    label,
    shortcut: shortcut.keys,
    size,
    "aria-disabled": disabled || undefined,
    "aria-keyshortcuts": shortcut.aria,
    ...KEEPS_FOCUS,
  } as const;
  // A press on a disabled button lands on the wrapper, which keeps focus in the text too.
  return (
    <span className="flex" {...KEEPS_FOCUS}>
      {pressed === undefined ? (
        <IconButton {...common} onClick={disabled ? undefined : onPress}>
          {sized(icon)}
        </IconButton>
      ) : (
        <ToggleButton
          {...common}
          labelHidden
          icon={sized(icon)}
          pressed={pressed}
          onPressedChange={onPress}
        />
      )}
    </span>
  );
}
