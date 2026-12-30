"use client";

import { Menu, MenuRadioGroup, MenuRadioItem } from "@lynstack/gom-react/menu";
import type { ReactNode } from "react";

/**
 * One choice of a `RadioMenu`: its value, its words, an icon before them, and the language they
 * are in where it isn't the page's (a language named in itself).
 */
export type RadioMenuOption<V extends string> = {
  value: V;
  label: string;
  icon?: ReactNode;
  lang?: string;
};

/**
 * A button that opens a menu of choices, one of them `value`: choosing one (a click, a tap, Enter
 * or Space) calls `onValueChange` and closes the menu. An ARIA menu of `menuitemradio`s.
 */
export function RadioMenu<V extends string>({
  trigger,
  triggerClassName,
  triggerLabel,
  label,
  value,
  options,
  onValueChange,
  align = "start",
  className,
  focusAfterChoice,
}: {
  /** What the button shows. */
  trigger: ReactNode;
  triggerClassName: string;
  /**
   * The button's name where what it shows doesn't name it (an icon alone, a code): starting with
   * any words it shows, as a voice command names what it sees.
   */
  triggerLabel?: string;
  /** The choices' heading, shown above them and naming their group. */
  label: string;
  value: V;
  options: readonly RadioMenuOption<V>[];
  onValueChange: (value: V) => void;
  /** Which edge of the button the menu lines up with. */
  align?: "start" | "end";
  /** The menu's classes, e.g. its width. */
  className?: string;
  /**
   * What takes focus once a choice closes the menu, in place of the button: what the choice
   * applies to, such as a text being typed. Closed without a choice, focus returns to the button.
   */
  focusAfterChoice?: () => HTMLElement | null;
}) {
  return (
    <Menu
      align={align}
      className={className}
      trigger={
        <button type="button" className={triggerClassName} aria-label={triggerLabel}>
          {trigger}
        </button>
      }
      finalFocus={focusAfterChoice}
    >
      <MenuRadioGroup
        label={label}
        value={value}
        onValueChange={(next) => onValueChange(next as V)}
      >
        {options.map((option) => (
          <MenuRadioItem key={option.value} value={option.value}>
            {option.icon}
            <span lang={option.lang}>{option.label}</span>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}
