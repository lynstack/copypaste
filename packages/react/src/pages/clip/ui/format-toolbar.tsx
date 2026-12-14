"use client";

import { useSyncExternalStore, type ReactNode, type Ref } from "react";
import { FORMAT_KEYS, type Format, type FormatState } from "#/shared/editor";
import { useMessages } from "#/shared/i18n";
import {
  BoldIcon,
  Button,
  CodeBlockIcon,
  CodeIcon,
  HeadingIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  ListTodoIcon,
  QuoteIcon,
  StrikethroughIcon,
  Toolbar,
} from "#/shared/ui";
import { useKeyboardInset } from "./typing-on-touch";

const ICONS = {
  bold: <BoldIcon />,
  italic: <ItalicIcon />,
  strike: <StrikethroughIcon />,
  code: <CodeIcon />,
  heading: <HeadingIcon />,
  quote: <QuoteIcon />,
  bulletList: <ListIcon />,
  orderedList: <ListOrderedIcon />,
  taskList: <ListTodoIcon />,
  link: <LinkIcon />,
  codeBlock: <CodeBlockIcon />,
} satisfies Record<Format, ReactNode>;

/** The buttons in groups, as the toolbar sets them apart. */
const GROUPS: readonly (readonly Format[])[] = [
  ["bold", "italic", "strike", "code"],
  ["heading", "quote"],
  ["bulletList", "orderedList", "taskList"],
  ["link", "codeBlock"],
];

type Keyboard = "apple" | "other";
const keyboardOf = (): Keyboard =>
  /Mac|iPhone|iPad/.test(navigator.userAgent) ? "apple" : "other";
const noop = () => () => {};

/** Each modifier as shortcuts name it (`Mod-`), as each keyboard spells it and ARIA names it. */
const MODIFIERS = {
  "Mod-": { apple: "⌘", other: "Ctrl+", aria: { apple: "Meta+", other: "Control+" } },
  "Alt-": { apple: "⌥", other: "Alt+", aria: { apple: "Alt+", other: "Alt+" } },
  "Shift-": { apple: "⇧", other: "Shift+", aria: { apple: "Shift+", other: "Shift+" } },
} as const;

/** The order each keyboard's menus list modifiers in: ⌥⇧⌘ on Apple's, Ctrl+Alt+Shift+ else. */
const ORDER: Record<Keyboard, readonly (keyof typeof MODIFIERS)[]> = {
  apple: ["Alt-", "Shift-", "Mod-"],
  other: ["Mod-", "Alt-", "Shift-"],
};

/**
 * A shortcut as the person's keyboard spells it (`Mod-Shift-x` reads ⇧⌘X or Ctrl+Shift+X), and
 * as `aria-keyshortcuts` names it.
 */
function useShortcut(key: string) {
  const kind = useSyncExternalStore<Keyboard>(noop, keyboardOf, () => "other");
  const last = key.slice(key.lastIndexOf("-") + 1);
  const held = ORDER[kind].filter((modifier) => key.includes(modifier));
  return {
    words: held.map((m) => MODIFIERS[m][kind]).join("") + last.toUpperCase(),
    aria: held.map((m) => MODIFIERS[m].aria[kind]).join("") + last,
  };
}

function FormatButton({
  format,
  pressed,
  unavailable,
  onFormat,
  size,
}: {
  format: Format;
  pressed: boolean;
  /** The selection can't take it: the button reads as disabled and keeps its focus. */
  unavailable: boolean;
  onFormat: (format: Format) => void;
  size: "icon-xs" | "icon";
}) {
  const t = useMessages().clip.text;
  const shortcut = useShortcut(FORMAT_KEYS[format]);
  return (
    // The tooltip sits on a wrapper: on the button, a screen reader would read its name twice.
    <span title={`${t.formats[format]} (${shortcut.words})`} className="flex">
      <Button
        variant="ghost"
        size={size}
        aria-pressed={pressed}
        aria-disabled={unavailable || undefined}
        aria-label={t.formats[format]}
        aria-keyshortcuts={shortcut.aria}
        // Pressing keeps focus in the text, so the selection it applies to stays, and on a phone
        // the keyboard stays open.
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        // A command refuses a format its selection can't take, so a press here changes nothing.
        onClick={() => onFormat(format)}
      >
        {/* At the text's size, as other toolbars draw them, in a button sized to the row. */}
        <span className="flex text-base">{ICONS[format]}</span>
      </Button>
    </span>
  );
}

/**
 * The format buttons, in groups, each pressed while the selection is in its format and disabled
 * where the selection can't take it: in the clip's toolbar, or in the row over a phone's
 * keyboard (`size` "icon", 44 px).
 */
export function FormatButtons({
  formats,
  onFormat,
  size = "icon-xs",
}: {
  formats: FormatState;
  onFormat: (format: Format) => void;
  size?: "icon-xs" | "icon";
}) {
  return GROUPS.map((group, i) => (
    <span key={group.join()} className="flex shrink-0 items-center gap-0.5">
      {i > 0 && <span aria-hidden className="mx-1 h-5 w-px bg-border" />}
      {group.map((format) => (
        <FormatButton
          key={format}
          format={format}
          pressed={formats.pressed.has(format)}
          unavailable={formats.unavailable.has(format)}
          onFormat={onFormat}
          size={size}
        />
      ))}
    </span>
  ));
}

/**
 * The format buttons in a row over a touch screen's keyboard while the text holds focus, placed
 * by the keyboard's height (`useKeyboardInset`), which scrolls sideways where they don't fit.
 * `ref` is its element, which the text keeps its caret above.
 */
export function KeyboardFormatRow({
  formats,
  onFormat,
  ref,
}: {
  formats: FormatState;
  onFormat: (format: Format) => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const t = useMessages().clip.text;
  const bottom = useKeyboardInset();
  return (
    <div
      ref={ref}
      // With no keyboard open (a tablet's own), clear of the home indicator.
      style={{ bottom, paddingBottom: bottom === 0 ? "env(safe-area-inset-bottom)" : undefined }}
      className="fixed inset-x-0 z-40 border-t border-border bg-card"
    >
      <Toolbar
        label={t.formatting}
        className="flex [scrollbar-width:none] items-center overflow-x-auto px-1.5"
      >
        <FormatButtons formats={formats} onFormat={onFormat} size="icon" />
      </Toolbar>
    </div>
  );
}
