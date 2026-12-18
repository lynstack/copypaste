"use client";

import { Menu } from "@ark-ui/react/menu";
import { cx } from "@lynstack/class-recipe";
import { useRef, type ReactNode } from "react";
import { FLOATING_PANEL } from "./floating-panel.ts";
import { ChevronRightIcon } from "./icons.tsx";
import { OVERLAY_LAYER } from "./layers.ts";
import { MENU_ITEM } from "./menu-item.ts";

/** A line between two groups of a menu's entries. */
export const MENU_SEPARATOR = "separator";

/** Something a menu does: its value, its words, and whether it has nothing to do now. */
export type MenuAction<V extends string> = { value: V; label: string; disabled?: boolean };

/** An entry of an `ActionMenu`: an action, a line, or a menu of more that opens beside it. */
export type MenuEntry<V extends string> =
  | MenuAction<V>
  | typeof MENU_SEPARATOR
  | { label: string; entries: readonly (MenuAction<V> | typeof MENU_SEPARATOR)[] };

const SEPARATOR = "-mx-1.5 my-1.5 border-t border-border";

function Entries<V extends string>({
  entries,
  onAction,
}: {
  entries: readonly MenuEntry<V>[];
  onAction: (value: V) => void;
}) {
  return entries.map((entry, i) => {
    // A menu's entries are a fixed list: none moves among the others.
    const key = i;
    if (entry === MENU_SEPARATOR) return <Menu.Separator key={key} className={SEPARATOR} />;
    if ("entries" in entry) {
      return (
        <Menu.Root
          key={key}
          lazyMount
          unmountOnExit
          positioning={{ placement: "right-start", gutter: 4 }}
          // A value Ark gives is one of the entries', each item's value being its action's.
          onSelect={(details) => onAction(details.value as V)}
        >
          <Menu.TriggerItem className={MENU_ITEM}>
            <span className="flex-1">{entry.label}</span>
            <ChevronRightIcon />
          </Menu.TriggerItem>
          <Menu.Positioner className={OVERLAY_LAYER}>
            <Menu.Content className={FLOATING_PANEL}>
              <Entries entries={entry.entries} onAction={onAction} />
            </Menu.Content>
          </Menu.Positioner>
        </Menu.Root>
      );
    }
    return (
      <Menu.Item key={key} value={entry.value} disabled={entry.disabled} className={MENU_ITEM}>
        {entry.label}
      </Menu.Item>
    );
  });
}

/**
 * A menu of things to do, some in menus of their own that open beside it: choosing one (a click,
 * a tap, Enter or Space) calls `onAction` and closes it. It opens from its button (`trigger`),
 * or with none at `point`, where a context menu was asked for, for as long as `point` is given.
 */
export function ActionMenu<V extends string>({
  label,
  entries,
  onAction,
  trigger,
  point,
  onClose,
  className,
  focusAfterAction,
}: {
  /** The menu's name where it has no button: its button names it. */
  label?: string;
  entries: readonly MenuEntry<V>[];
  onAction: (value: V) => void;
  /**
   * The button that opens the menu: what it shows, its classes, and its name where what it
   * shows doesn't name it (an icon alone).
   */
  trigger?: { content: ReactNode; className: string; label?: string };
  /** Where the menu opens with no button, in px from the window's corner; null while closed. */
  point?: { x: number; y: number } | null;
  /** Called when the menu closes, whichever way: with a `point`, the time to take it away. */
  onClose?: () => void;
  /** The menu's classes, e.g. its width. */
  className?: string;
  /**
   * What takes focus once the menu closes, in place of its button: after an action, what the
   * action applies to; with no button, also when it closes without one.
   */
  focusAfterAction?: () => HTMLElement | null;
}) {
  const acted = useRef(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const act = (value: V) => {
    acted.current = true;
    onAction(value);
  };
  return (
    <Menu.Root
      lazyMount
      unmountOnExit
      open={trigger ? undefined : Boolean(point)}
      positioning={{
        placement: "bottom-start",
        gutter: 6,
        // With no button, the menu hangs from the place the point is given.
        getAnchorElement: trigger ? undefined : () => anchor.current,
      }}
      onOpenChange={({ open }) => {
        if (open) acted.current = false;
        else onClose?.();
      }}
      onSelect={(details) => act(details.value as V)}
      finalFocusEl={() => (acted.current || !trigger ? (focusAfterAction?.() ?? null) : null)}
    >
      {trigger && (
        <Menu.Trigger className={trigger.className} aria-label={trigger.label}>
          {trigger.content}
        </Menu.Trigger>
      )}
      {!trigger && point && (
        <span
          ref={anchor}
          aria-hidden
          className="pointer-events-none fixed size-0"
          style={{ left: point.x, top: point.y }}
        />
      )}
      <Menu.Positioner className={OVERLAY_LAYER}>
        <Menu.Content
          aria-label={trigger ? undefined : label}
          className={cx(FLOATING_PANEL, "min-w-44", className)}
        >
          <Entries entries={entries} onAction={act} />
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
  );
}
