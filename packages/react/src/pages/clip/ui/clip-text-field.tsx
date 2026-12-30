"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { pastedAs, TextSize, textOverLimit } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import { takesFiles } from "#/shared/config";
import {
  MarkdownEditor,
  NO_FORMATS,
  useHistory,
  type EditorCommand,
  type LocalSelection,
  type MenuPoint,
  type RemoteCursor,
  type TextSource,
} from "#/shared/editor";
import { useLocale, useMessages } from "#/shared/i18n";
import {
  Banner,
  Button,
  cardRecipe,
  CopyButton,
  SegmentedControl,
  Spinner,
  Toolbar,
} from "#/shared/ui";
import { FILES_HEADING_ID } from "./files/attached-files";
import { FormatButtons } from "./format-toolbar";
import { KeyboardFormatRow } from "./keyboard-format-row";
import { EDITOR_MIN_HEIGHT, TEXT_FOOTER, TEXT_TOOLBAR, textDock } from "./layout";
import { TableMenu } from "./table-menu";
import { useTypingOnTouch } from "./typing-on-touch";
import { useEditMode } from "../model/text/use-edit-mode";

// 16 px: iOS zooms into a field whose text is smaller.
export const EDITOR_TEXT = `${EDITOR_MIN_HEIGHT} font-sans text-base/relaxed`;

/**
 * The clip's text in one card, as tall as the text is long: on top the formats (off a touch
 * screen), the choice of Formatted or Source, and Copy, which stay at the screen's top as the
 * page scrolls; the editor; its size and `saveStatus` (then `filesJump` and `checks` at the
 * line's end), which stay at the screen's bottom, `overlay` floating over the text's bottom left
 * above them. When the text is too large to save, a banner above says what to do.
 */
export function ClipTextField({
  text,
  shared,
  readOnly,
  onEditorElement,
  peerCarets,
  onSelection,
  onAttach,
  onPasteTooLarge,
  onMoveToFile,
  moving,
  saveStatus,
  filesJump,
  checks,
  overlay,
}: {
  text: string;
  /** The same text, for the editor to edit. */
  shared: TextSource;
  /** Burned or ended: no typing, pasting, attaching or moving the text to a file. */
  readOnly: boolean;
  /** The editable element while it is mounted, to move focus to; null after. */
  onEditorElement: (el: HTMLElement | null) => void;
  /** The other devices' carets in the text. */
  peerCarets?: readonly RemoteCursor[];
  /** The editor's selection as it changes; null when focus leaves it. */
  onSelection?: (selection: LocalSelection | null) => void;
  /** Files pasted into the text, to attach. */
  onAttach: (files: File[]) => void;
  /** Pasted text that would take the text over the site's `maxTextBytes`; it isn't inserted. */
  onPasteTooLarge: (text: string, maxTextBytes: number) => void;
  onMoveToFile: () => void;
  /** The text is being moved into a file; it leaves the editor once the file is uploaded. */
  moving: boolean;
  /** The save's state, after the text's size. */
  saveStatus?: ReactNode;
  /** At the line's end, before `checks`: what the files card holds, and a way to it. */
  filesJump?: ReactNode;
  /** At the footer's end, where live sync brings no change: checking for changes. */
  checks?: ReactNode;
  /** Shown over the text's bottom left, such as who else is typing. */
  overlay?: ReactNode;
}) {
  const m = useMessages();
  const t = m.clip.text;
  const { locale } = useLocale();
  const limits = useSiteLimits();
  const overLimit = readOnly ? null : textOverLimit(text, limits);
  const tooLarge = overLimit !== null;
  const movedFrom = useRef(false);
  const { mode, choose } = useEditMode();
  const source = mode === "source";
  const [formats, setFormats] = useState(NO_FORMATS);
  const [tableMenuAt, setTableMenuAt] = useState<MenuPoint | null>(null);
  const history = useHistory(shared);
  const runCommand = useRef<((command: EditorCommand) => void) | null>(null);
  const [editorFocused, setEditorFocused] = useState(false);
  const typingOnTouch = useTypingOnTouch();
  const onCommand = (command: EditorCommand) => runCommand.current?.(command);
  // The row over the keyboard, where the toolbar's buttons are out of reach.
  const showsKeyboardRow = !readOnly && editorFocused && typingOnTouch;
  const textElement = useRef<HTMLElement | null>(null);
  const keyboardRow = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  // Unknown limits offer files: the server refuses them on a site that takes none.
  const offersFiles = limits === null || takesFiles(limits);

  // The moved text takes the banner, and the focused button in it, away: focus follows the file.
  useLayoutEffect(() => {
    if (tooLarge || !movedFrom.current) return;
    movedFrom.current = false;
    if (document.activeElement === document.body)
      document.getElementById(FILES_HEADING_ID)?.focus();
  }, [tooLarge]);

  return (
    <>
      {overLimit !== null && (
        // Not read: the save status says it, and reading it would interrupt typing.
        <Banner
          tone="danger"
          icon={<AlertIcon />}
          actions={
            offersFiles && (
              <Button
                variant="secondary"
                size="sm"
                busy={moving}
                onClick={() => {
                  movedFrom.current = true;
                  onMoveToFile();
                }}
              >
                {moving && <Spinner />}
                {moving ? t.moving : m.clipCommon.moveToFile}
              </Button>
            )
          }
        >
          {t.tooLarge(overLimit, offersFiles)}
        </Banner>
      )}

      <div
        className={cardRecipe({ padding: "none", variant: "field", className: "flex flex-col" })}
      >
        <div ref={toolbar} className={TEXT_TOOLBAR}>
          {!readOnly && (
            // Off a touch screen; on one they sit over the keyboard instead (`useTypingOnTouch`).
            <Toolbar
              label={t.formatting}
              className="flex flex-wrap items-center pointer-coarse:hidden"
            >
              <FormatButtons
                formats={formats}
                history={history}
                onCommand={onCommand}
                textElement={() => textElement.current}
                more={{ onTableMenu: setTableMenuAt }}
              />
            </Toolbar>
          )}
          {/* After the formats; first on a touch screen, which shows them over its keyboard. */}
          <span className="ml-auto pointer-coarse:ml-0">
            <SegmentedControl
              label={t.views.label}
              labelHidden
              size="sm"
              value={source ? "source" : "live"}
              options={[
                { value: "live", label: t.views.live },
                { value: "source", label: t.views.source },
              ]}
              onValueChange={choose}
            />
          </span>
          <span aria-hidden className="mx-1 h-5 w-px bg-border pointer-coarse:hidden" />
          <CopyButton
            label={t.copy}
            value={text}
            icon={CopyIcon}
            variant="ghost"
            size="xs"
            labelShown="from-xl"
            className="pointer-coarse:ml-auto"
          />
        </div>
        <div className="relative">
          <MarkdownEditor
            text={shared}
            // Text no one can edit shows no syntax at the caret, where there is nothing to edit.
            mode={source ? "source" : readOnly ? "reading" : "live"}
            readOnly={readOnly}
            label={t.label}
            placeholder={readOnly ? "" : t.placeholder(offersFiles)}
            onContentElement={(el) => {
              textElement.current = el;
              onEditorElement(el);
            }}
            remoteCursors={peerCarets}
            onSelection={(selection) => {
              setEditorFocused(selection !== null);
              onSelection?.(selection);
            }}
            onFormats={setFormats}
            onTableMenu={setTableMenuAt}
            onCommands={(run) => {
              runCommand.current = run;
            }}
            onPaste={(e, selection) => {
              if (readOnly || !e.clipboardData) return false;
              const paste = pastedAs(e.clipboardData, { text, selection }, limits);
              if (paste.as === "files") onAttach(paste.files);
              else if (paste.as === "file") onPasteTooLarge(paste.pasted, paste.maxTextBytes);
              return paste.as !== "text";
            }}
            // The toolbar covers the window's top while it sticks there. Its bottom is covered
            // by the format row over the keyboard, from the row's top down, or else by the line
            // under the text, up from where it sticks.
            covers={() => {
              const row = keyboardRow.current;
              const line = dock.current;
              return {
                top: toolbar.current?.offsetHeight ?? 0,
                bottom: row
                  ? window.innerHeight - row.getBoundingClientRect().top
                  : line
                    ? line.offsetHeight + (parseFloat(getComputedStyle(line).bottom) || 0)
                    : 0,
              };
            }}
            className={EDITOR_TEXT}
          />
          {formats.table && (
            <TableMenu
              table={formats.table}
              onCommand={onCommand}
              point={tableMenuAt}
              onClose={() => setTableMenuAt(null)}
              textElement={() => textElement.current}
            />
          )}
        </div>
        <div ref={dock} className={textDock({ pinned: !showsKeyboardRow })}>
          {overlay && (
            <div className="pointer-events-none absolute bottom-full left-3 mb-3">{overlay}</div>
          )}
          <div className={TEXT_FOOTER}>
            {/* Cut short first, so the save's state and the buttons at the end always fit. */}
            <span className="min-w-0 truncate tabular-nums">
              {t.characters(text.length.toLocaleString(locale), text.length)}
            </span>
            <TextSize text={text} />
            {saveStatus}
            <span aria-hidden className="flex-1" />
            {filesJump}
            {checks}
          </div>
        </div>
      </div>
      {showsKeyboardRow && (
        <KeyboardFormatRow
          formats={formats}
          history={history}
          onCommand={onCommand}
          onTableMenu={setTableMenuAt}
          onHide={() => textElement.current?.blur()}
          ref={keyboardRow}
        />
      )}
    </>
  );
}
