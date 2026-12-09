"use client";

import { Menu } from "@ark-ui/react/menu";
import { cx } from "@lynstack/class-recipe";
import type { ReactNode } from "react";
import { FLOATING_PANEL } from "./floating-panel.ts";
import { CheckIcon } from "./icons.tsx";
import { OVERLAY_LAYER } from "./layers.ts";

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

// Ark (zag) places the menu, moves its highlight with the pointer and the arrow keys (which choose
// nothing) and closes it on a choice, Escape or a press outside, returning focus to the button.
// The highlight is its state's attribute, selected with its scope and part, as Ark v6 keeps them.
const ITEM =
  "relative flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 pointer-coarse:min-h-11 [&[data-scope=menu][data-part=item][data-highlighted]]:bg-accent [&[data-scope=menu][data-part=item][data-highlighted]]:text-accent-foreground [&[data-scope=menu][data-part=item][data-highlighted]]:outline-2 [&[data-scope=menu][data-part=item][data-highlighted]]:outline-ring";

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
}) {
  return (
    <Menu.Root lazyMount unmountOnExit positioning={{ placement: `bottom-${align}`, gutter: 6 }}>
      <Menu.Trigger className={triggerClassName} aria-label={triggerLabel}>
        {trigger}
      </Menu.Trigger>
      <Menu.Positioner className={OVERLAY_LAYER}>
        <Menu.Content className={cx(FLOATING_PANEL, className)}>
          <Menu.RadioItemGroup
            value={value}
            // A value Ark gives is one of `options`', each item's value being its option's.
            onValueChange={(details) => onValueChange(details.value as V)}
          >
            <Menu.ItemGroupLabel className="px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">
              {label}
            </Menu.ItemGroupLabel>
            {options.map((option) => (
              <Menu.RadioItem key={option.value} value={option.value} className={ITEM}>
                {option.icon}
                <Menu.ItemText className="flex-1" lang={option.lang}>
                  {option.label}
                </Menu.ItemText>
                <Menu.ItemIndicator>
                  <CheckIcon />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioItemGroup>
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
  );
}
