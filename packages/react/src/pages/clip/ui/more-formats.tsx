"use client";

import { MoreIcon } from "@lynstack/gom-react/icons/more";
import { useRef } from "react";
import type { EditorCommand, FormatState, MenuPoint } from "#/shared/editor";
import { useMessages } from "#/shared/i18n";
import { ActionMenu, iconButtonVariants } from "#/shared/ui";

/**
 * The buttons the clip's toolbar takes into its More menu below `xl`, where it has no room for
 * them on one row: the last of a list's and the last group.
 */
export const IN_MORE = new Set(["indent", "outdent", "codeBlock", "table"]);

/** The look of a menu's button: as a pressed button's while the selection is in what it sets. */
export const menuButton = (pressed: boolean) =>
  iconButtonVariants({ size: "xs", variant: pressed ? "active" : "ghost" });

/** What the More menu does: each button it takes in. */
type MoreAction = "indent" | "outdent" | "codeBlock" | "table";

/**
 * The menu below `xl` that holds the buttons the toolbar has no room for (`IN_MORE`): a list
 * item's indent and unindent, a code block, and a table, which inserts one or, with the caret in
 * one, opens the table's menu at the menu's button (`onTableMenu`). Its button shows as pressed
 * while the selection is in a code block or a table.
 */
export function MoreFormats({
  formats,
  onCommand,
  onTableMenu,
  textElement,
}: {
  formats: FormatState;
  onCommand: (command: EditorCommand) => void;
  onTableMenu: (at: MenuPoint) => void;
  textElement?: () => HTMLElement | null;
}) {
  const t = useMessages().clip.text;
  const at = useRef<HTMLSpanElement>(null);
  const pressed = formats.pressed.has("codeBlock") || formats.table !== null;
  const act = (action: MoreAction) => {
    if (action === "codeBlock") return onCommand({ format: "codeBlock" });
    if (action !== "table") return onCommand({ edit: action });
    const box = at.current?.getBoundingClientRect();
    if (formats.table && box) onTableMenu({ x: box.left, y: box.bottom });
    else onCommand({ insert: "table" });
  };
  return (
    <span ref={at} className="flex xl:hidden">
      <ActionMenu<MoreAction>
        entries={[
          { value: "indent", label: t.edits.indent, disabled: !formats.canIndent },
          { value: "outdent", label: t.edits.outdent, disabled: !formats.canOutdent },
          { value: "codeBlock", label: t.formats.codeBlock },
          { value: "table", label: formats.table ? t.table.menu : t.table.insert },
        ]}
        onAction={act}
        focusAfterAction={textElement}
        trigger={{
          content: <MoreIcon />,
          label: t.moreFormats,
          className: menuButton(pressed),
        }}
      />
    </span>
  );
}
