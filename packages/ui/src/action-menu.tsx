"use client";

import { ContextMenu, Menu, MenuItem, MenuSeparator, MenuSub } from "@lynstack/gom-react/menu";
import type { ReactNode } from "react";

/** A line between two groups of a menu's entries. */
export const MENU_SEPARATOR = "separator";

/** Something a menu does: its value, its words, and whether it has nothing to do now. */
export type MenuAction<V extends string> = { value: V; label: string; disabled?: boolean };

/** An entry of an `ActionMenu`: an action, a line, or a menu of more that opens beside it. */
export type MenuEntry<V extends string> =
  | MenuAction<V>
  | typeof MENU_SEPARATOR
  | { label: string; entries: readonly (MenuAction<V> | typeof MENU_SEPARATOR)[] };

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
    if (entry === MENU_SEPARATOR) return <MenuSeparator key={key} />;
    if ("entries" in entry) {
      return (
        <MenuSub key={key} label={entry.label}>
          <Entries entries={entry.entries} onAction={onAction} />
        </MenuSub>
      );
    }
    return (
      <MenuItem key={key} disabled={entry.disabled} onSelect={() => onAction(entry.value)}>
        {entry.label}
      </MenuItem>
    );
  });
}

export function ActionMenu<V extends string>({
  label = "",
  entries,
  onAction,
  trigger,
  point,
  onClose,
  className,
  focusAfterAction,
}: {
  label?: string;
  entries: readonly MenuEntry<V>[];
  onAction: (value: V) => void;
  trigger?: { content: ReactNode; className: string; label?: string };
  point?: { x: number; y: number } | null;
  onClose?: () => void;
  className?: string;
  focusAfterAction?: () => HTMLElement | null;
}) {
  if (!trigger) {
    return (
      <ContextMenu
        point={point}
        label={label}
        className={className}
        onClose={() => onClose?.()}
        finalFocus={focusAfterAction}
      >
        <Entries entries={entries} onAction={onAction} />
      </ContextMenu>
    );
  }
  return (
    <Menu
      className={className}
      trigger={
        <button type="button" className={trigger.className} aria-label={trigger.label}>
          {trigger.content}
        </button>
      }
      onOpenChange={(open) => {
        if (!open) onClose?.();
      }}
      finalFocus={focusAfterAction}
    >
      <Entries entries={entries} onAction={onAction} />
    </Menu>
  );
}
