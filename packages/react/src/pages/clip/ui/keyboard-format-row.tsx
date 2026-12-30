"use client";

import { HeadingIcon } from "@lynstack/gom-react/icons/heading";
import { KeyboardHideIcon } from "@lynstack/gom-react/icons/keyboard-hide";
import { useState, type Ref } from "react";
import {
  HEADING_LEVELS,
  type EditorCommand,
  type FormatState,
  type HeadingLevel,
  type MenuPoint,
} from "#/shared/editor";
import { useMessages } from "#/shared/i18n";
import { IconButton, ToggleButton, Toolbar } from "#/shared/ui";
import { FormatButtons } from "./format-toolbar";
import { KEEPS_FOCUS, type History } from "./tool-button";
import { useKeyboardInset } from "./typing-on-touch";

/**
 * A heading's levels as buttons in the row over the keyboard, after the heading's own button,
 * which puts the formats back: a menu would take focus from the text and close the keyboard.
 */
function HeadingLevels({
  level,
  onLevel,
  onClose,
}: {
  level: HeadingLevel;
  onLevel: (level: HeadingLevel) => void;
  onClose: () => void;
}) {
  const t = useMessages().clip.text;
  return (
    <>
      <ToggleButton
        label={t.heading}
        labelHidden
        icon={<HeadingIcon />}
        pressed={level > 0}
        aria-expanded
        {...KEEPS_FOCUS}
        onPressedChange={onClose}
      />
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
      <span
        role="group"
        aria-label={t.headingLevels}
        className="flex shrink-0 items-center gap-0.5"
      >
        {HEADING_LEVELS.map((choice) => (
          <ToggleButton
            key={choice}
            label={t.headingLevel(choice)}
            pressed={choice === level}
            size="sm"
            className="shrink-0"
            {...KEEPS_FOCUS}
            onPressedChange={() => onLevel(choice)}
          />
        ))}
      </span>
    </>
  );
}

/**
 * The toolbar's buttons in a row over a touch screen's keyboard while the text holds focus,
 * placed by the keyboard's height (`useKeyboardInset`), which scrolls sideways where they don't
 * fit, before a button that puts the keyboard away, which stays at the row's end. The heading's
 * button shows the levels in their place until one is chosen or it is pressed again; the table's
 * opens the menu `onTableMenu` shows. `ref` is its element, which the text keeps its caret above.
 */
export function KeyboardFormatRow({
  formats,
  history,
  onCommand,
  onTableMenu,
  onHide,
  ref,
}: {
  formats: FormatState;
  history: History;
  onCommand: (command: EditorCommand) => void;
  /**
   * Opens the table's menu at a point of the screen: the row goes away once a menu takes focus
   * from the text, so the menu is not its own.
   */
  onTableMenu: (at: MenuPoint) => void;
  /** Puts the keyboard away, by taking focus from the text: the row goes with it. */
  onHide: () => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const t = useMessages().clip.text;
  const bottom = useKeyboardInset();
  const [headings, setHeadings] = useState(false);
  return (
    <div
      ref={ref}
      // With no keyboard open (a tablet's own), clear of the home indicator.
      style={{ bottom, paddingBottom: bottom === 0 ? "env(safe-area-inset-bottom)" : undefined }}
      className="fixed inset-x-0 z-40 flex items-center border-t border-border bg-card"
    >
      <Toolbar label={t.formatting} overflow="scroll" className="min-w-0 flex-1">
        {headings ? (
          <HeadingLevels
            level={formats.heading}
            onLevel={(heading) => {
              onCommand({ heading });
              setHeadings(false);
            }}
            onClose={() => setHeadings(false)}
          />
        ) : (
          <FormatButtons
            formats={formats}
            history={history}
            onCommand={onCommand}
            onHeadings={() => setHeadings(true)}
            onTableMenu={onTableMenu}
            size="md"
          />
        )}
      </Toolbar>
      {/* Always in reach, at the row's end: a phone with no key for it has no other way to
          put its keyboard away and get the page's bottom bar back. */}
      <span className="flex shrink-0 border-l border-border px-1.5">
        <IconButton label={t.hideKeyboard} {...KEEPS_FOCUS} onClick={onHide}>
          <KeyboardHideIcon />
        </IconButton>
      </span>
    </div>
  );
}
