"use client";

import { BoldIcon } from "@lynstack/gom-react/icons/bold";
import { CodeIcon } from "@lynstack/gom-react/icons/code";
import { CodeBlockIcon } from "@lynstack/gom-react/icons/code-block";
import { HeadingIcon } from "@lynstack/gom-react/icons/heading";
import { IndentIcon } from "@lynstack/gom-react/icons/indent";
import { ItalicIcon } from "@lynstack/gom-react/icons/italic";
import { LinkIcon } from "@lynstack/gom-react/icons/link";
import { ListIcon } from "@lynstack/gom-react/icons/list";
import { ListOrderedIcon } from "@lynstack/gom-react/icons/list-ordered";
import { ListTodoIcon } from "@lynstack/gom-react/icons/list-todo";
import { OutdentIcon } from "@lynstack/gom-react/icons/outdent";
import { QuoteIcon } from "@lynstack/gom-react/icons/quote";
import { RedoIcon } from "@lynstack/gom-react/icons/redo";
import { StrikethroughIcon } from "@lynstack/gom-react/icons/strikethrough";
import { TableIcon } from "@lynstack/gom-react/icons/table";
import { UndoIcon } from "@lynstack/gom-react/icons/undo";
import type { ReactNode } from "react";
import {
  EDIT_KEYS,
  FORMAT_KEYS,
  HEADING_LEVELS,
  type Edit,
  type EditorCommand,
  type Format,
  type FormatState,
  type HeadingLevel,
  type MenuPoint,
} from "#/shared/editor";
import { useMessages } from "#/shared/i18n";
import { IconButton, RadioMenu, ToggleButton } from "#/shared/ui";
import { IN_MORE, menuButton, MoreFormats } from "./more-formats";
import { TableMenu } from "./table-menu";
import { KEEPS_FOCUS, ToolButton, type History, type Size } from "./tool-button";

const FORMAT_ICONS = {
  bold: <BoldIcon />,
  italic: <ItalicIcon />,
  strike: <StrikethroughIcon />,
  code: <CodeIcon />,
  quote: <QuoteIcon />,
  bulletList: <ListIcon />,
  orderedList: <ListOrderedIcon />,
  taskList: <ListTodoIcon />,
  link: <LinkIcon />,
  codeBlock: <CodeBlockIcon />,
} satisfies Record<Format, ReactNode>;

const EDIT_ICONS = {
  undo: <UndoIcon />,
  redo: <RedoIcon />,
  indent: <IndentIcon />,
  outdent: <OutdentIcon />,
} satisfies Record<Edit, ReactNode>;

/**
 * A button of the toolbar: a format's, an edit's, the one that sets a heading's level, or the
 * table's.
 */
type Item = { format: Format } | { edit: Edit } | "heading" | "table";

const idOf = (item: Item) =>
  typeof item === "string" ? item : "edit" in item ? item.edit : item.format;

/**
 * The buttons in groups, as the toolbar sets them apart, in the order of Obsidian's mobile
 * toolbar, with a code block's and a table's after them.
 */
const GROUPS: readonly (readonly Item[])[] = [
  [{ edit: "undo" }, { edit: "redo" }],
  ["heading"],
  [{ format: "bold" }, { format: "italic" }, { format: "strike" }, { format: "code" }],
  [{ format: "quote" }, { format: "link" }],
  [
    { format: "bulletList" },
    { format: "orderedList" },
    { format: "taskList" },
    { edit: "indent" },
    { edit: "outdent" },
  ],
  [{ format: "codeBlock" }, "table"],
];

/** The choices of a heading's level: a menu's values, which are strings. */
const LEVELS = HEADING_LEVELS.map((level) => ({ level, value: `${level}` }));

/** The button that opens a menu of a heading's levels, the selection's one checked. */
function HeadingMenu({
  level,
  onCommand,
  textElement,
}: {
  level: HeadingLevel;
  onCommand: (command: EditorCommand) => void;
  textElement?: () => HTMLElement | null;
}) {
  const t = useMessages().clip.text;
  return (
    <RadioMenu
      label={t.headingLevels}
      triggerLabel={t.heading}
      triggerClassName={menuButton(level > 0)}
      trigger=<HeadingIcon />
      value={`${level}`}
      focusAfterChoice={textElement}
      options={LEVELS.map(({ level: choice, value }) => ({ value, label: t.headingLevel(choice) }))}
      onValueChange={(value) => {
        const chosen = LEVELS.find((choice) => choice.value === value);
        if (chosen) onCommand({ heading: chosen.level });
      }}
    />
  );
}

/**
 * The toolbar's buttons, in groups, each format's pressed while the selection is in it, and an
 * edit's disabled while it has nothing to do (nothing to undo, no line to indent): in the
 * clip's toolbar, or in the row over a phone's keyboard (`size` "md", 44 px). The heading's
 * button opens a menu of levels, or with `onHeadings` calls it instead, for what shows them.
 * The table's button inserts a table; with the caret in one, it opens the table's menu instead,
 * its own or with `onTableMenu` the one that shows at a point. With `more`, the clip's toolbar's,
 * the last buttons (`IN_MORE`) go into a More menu below `xl` (`MoreFormats`).
 */
export function FormatButtons({
  formats,
  history,
  onCommand,
  onHeadings,
  onTableMenu,
  textElement,
  size = "xs",
  more,
}: {
  formats: FormatState;
  history: History;
  onCommand: (command: EditorCommand) => void;
  onHeadings?: () => void;
  /**
   * Opens the table's menu at a point of the screen, in place of the menu the table's button
   * holds: for a row of buttons that goes away once a menu takes focus from the text.
   */
  onTableMenu?: (at: MenuPoint) => void;
  /** The text's element, which takes focus back once a level is chosen from the menu. */
  textElement?: () => HTMLElement | null;
  size?: Size;
  /** Takes the last buttons into a menu below `xl`, which opens the table's menu at a point. */
  more?: { onTableMenu: (at: MenuPoint) => void };
}) {
  const t = useMessages().clip.text;
  const todo: Record<Edit, boolean> = {
    undo: history.canUndo,
    redo: history.canRedo,
    indent: formats.canIndent,
    outdent: formats.canOutdent,
  };
  const button = (item: Item) => {
    if (item === "heading") {
      return onHeadings ? (
        <ToggleButton
          key="heading"
          label={t.heading}
          labelHidden
          icon={<HeadingIcon />}
          pressed={formats.heading > 0}
          size={size}
          aria-expanded={false}
          {...KEEPS_FOCUS}
          onPressedChange={onHeadings}
        />
      ) : (
        <HeadingMenu
          key="heading"
          level={formats.heading}
          onCommand={onCommand}
          textElement={textElement}
        />
      );
    }
    if (item === "table" && formats.table && onTableMenu) {
      return (
        <IconButton
          key="table"
          label={t.table.menu}
          variant="active"
          size={size}
          aria-pressed
          aria-haspopup="menu"
          {...KEEPS_FOCUS}
          onClick={(event) => {
            const { left, top } = event.currentTarget.getBoundingClientRect();
            onTableMenu({ x: left, y: top });
          }}
        >
          <TableIcon />
        </IconButton>
      );
    }
    if (item === "table") {
      return formats.table ? (
        <TableMenu
          key="table"
          table={formats.table}
          onCommand={onCommand}
          textElement={textElement}
          trigger={{
            content: <TableIcon />,
            className: menuButton(true),
          }}
        />
      ) : (
        <IconButton
          key="table"
          label={t.table.insert}
          size={size}
          {...KEEPS_FOCUS}
          onClick={() => onCommand({ insert: "table" })}
        >
          <TableIcon />
        </IconButton>
      );
    }
    if ("edit" in item) {
      return (
        <ToolButton
          key={item.edit}
          label={t.edits[item.edit]}
          keys={EDIT_KEYS[item.edit]}
          icon={EDIT_ICONS[item.edit]}
          disabled={!todo[item.edit]}
          size={size}
          onPress={() => onCommand(item)}
        />
      );
    }
    return (
      <ToolButton
        key={item.format}
        label={t.formats[item.format]}
        keys={FORMAT_KEYS[item.format]}
        pressed={formats.pressed.has(item.format)}
        icon={FORMAT_ICONS[item.format]}
        size={size}
        onPress={() => onCommand(item)}
      />
    );
  };
  const movesToMore = (item: Item) => more !== undefined && IN_MORE.has(idOf(item));
  // Hidden by a style, not left out, so a width's change shows them again without a render.
  const placed = (item: Item) =>
    movesToMore(item) ? (
      <span key={idOf(item)} className="contents max-xl:hidden">
        {button(item)}
      </span>
    ) : (
      button(item)
    );
  const groups = GROUPS.map((group, i) => (
    <span
      key={group.map(idOf).join()}
      className={`flex shrink-0 items-center gap-0.5 ${group.every(movesToMore) ? "max-xl:hidden" : ""}`}
    >
      {i > 0 && <span aria-hidden className="mx-1 h-5 w-px bg-border" />}
      {group.map(placed)}
    </span>
  ));
  return (
    <>
      {groups}
      {more && (
        <MoreFormats
          formats={formats}
          onCommand={onCommand}
          onTableMenu={more.onTableMenu}
          textElement={textElement}
        />
      )}
    </>
  );
}
