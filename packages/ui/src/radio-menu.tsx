"use client";

import { Menu } from "@ark-ui/react/menu";
import { cx } from "@lynstack/class-recipe";
import { useRef, type ReactNode } from "react";
import { FLOATING_PANEL } from "./floating-panel.ts";
import { CheckIcon } from "./icons.tsx";
import { OVERLAY_LAYER } from "./layers.ts";
import { MENU_ITEM } from "./menu-item.ts";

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
  const chose = useRef(false);
  return (
    <Menu.Root
      lazyMount
      unmountOnExit
      positioning={{ placement: `bottom-${align}`, gutter: 6 }}
      onOpenChange={({ open }) => {
        if (open) chose.current = false;
      }}
      finalFocusEl={() => (chose.current ? (focusAfterChoice?.() ?? null) : null)}
    >
      <Menu.Trigger className={triggerClassName} aria-label={triggerLabel}>
        {trigger}
      </Menu.Trigger>
      <Menu.Positioner className={OVERLAY_LAYER}>
        <Menu.Content className={cx(FLOATING_PANEL, className)}>
          <Menu.RadioItemGroup
            value={value}
            // A value Ark gives is one of `options`', each item's value being its option's.
            onValueChange={(details) => {
              chose.current = true;
              onValueChange(details.value as V);
            }}
          >
            <Menu.ItemGroupLabel className="px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">
              {label}
            </Menu.ItemGroupLabel>
            {options.map((option) => (
              <Menu.RadioItem key={option.value} value={option.value} className={MENU_ITEM}>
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
