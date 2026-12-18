"use client";

import type { ReactNode } from "react";
import type { EditorCommand, MenuPoint, TableCommand, TableState } from "#/shared/editor";
import { useMessages } from "#/shared/i18n";
import { ActionMenu, MENU_SEPARATOR, type MenuEntry } from "#/shared/ui";

/** A row's commands and a column's, in groups a line sets apart, as Obsidian's menu has them. */
const ROW = [
  ["rowAbove", "rowBelow"],
  ["rowUp", "rowDown"],
  ["duplicateRow", "deleteRow"],
] as const satisfies readonly (readonly TableCommand[])[];
const COLUMN = [
  ["columnLeft", "columnRight"],
  ["columnToLeft", "columnToRight"],
  ["alignLeft", "alignCenter", "alignRight", "resetAlign"],
  ["duplicateColumn", "deleteColumn"],
] as const satisfies readonly (readonly TableCommand[])[];
const SORT = ["sortAscending", "sortDescending"] as const satisfies readonly TableCommand[];

type Grouped = Exclude<MenuEntry<TableCommand>, { entries: unknown }>;

/**
 * The menu of what to do to the table the caret is in (`table`), at its cell: its row's
 * commands and its column's, each in a menu of its own, and sorting; a command with nothing to
 * do there is disabled. It opens from `trigger`, a toolbar's button, or with none at `point`,
 * where the text asked for it. Focus goes back to the text once it closes.
 */
export function TableMenu({
  table,
  onCommand,
  trigger,
  point,
  onClose,
  textElement,
}: {
  table: TableState;
  onCommand: (command: EditorCommand) => void;
  trigger?: { content: ReactNode; className: string };
  point?: MenuPoint | null;
  onClose?: () => void;
  textElement?: () => HTMLElement | null;
}) {
  const t = useMessages().clip.text.table;
  const action = (command: TableCommand) => ({
    value: command,
    label: t.commands[command],
    disabled: !table.can[command],
  });
  const grouped = (groups: readonly (readonly TableCommand[])[]) =>
    groups.flatMap((group, i) => {
      const line: Grouped[] = i > 0 ? [MENU_SEPARATOR] : [];
      return [...line, ...group.map(action)];
    });
  const entries: MenuEntry<TableCommand>[] = [
    { label: t.row, entries: grouped(ROW) },
    { label: t.column, entries: grouped(COLUMN) },
    MENU_SEPARATOR,
    ...SORT.map(action),
  ];
  return (
    <ActionMenu
      label={t.menu}
      entries={entries}
      onAction={(command) => onCommand({ table: command })}
      trigger={trigger && { ...trigger, label: t.menu }}
      point={point}
      onClose={onClose}
      focusAfterAction={textElement}
    />
  );
}
