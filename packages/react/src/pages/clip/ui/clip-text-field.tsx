"use client";

import { cva } from "@lynstack/class-recipe";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { pastedAs, TextSize, textOverLimit } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import { takesFiles } from "#/shared/config";
import {
  MarkdownEditor,
  openLink,
  type Format,
  type FormatState,
  type LocalSelection,
  type RemoteCursor,
  type TextSource,
} from "#/shared/editor";
import { formatSize, useLocale, useMessages } from "#/shared/i18n";
import {
  AlertIcon,
  Banner,
  Button,
  cardVariants,
  CheckIcon,
  CopyButton,
  CopyIcon,
  LinkIcon,
  Spinner,
  Toolbar,
  useFocusFallback,
} from "#/shared/ui";
import { AttachButton } from "./files/attach-button";
import { FILES_HEADING_ID } from "./files/file-panel";
import { FormatButtons, KeyboardFormatRow } from "./format-toolbar";
import { EDITOR_HEIGHT, TEXT_FOOTER } from "./layout";
import { useTypingOnTouch } from "./typing-on-touch";
import { useTextView } from "../model/text/use-text-view";

const NO_FORMATS: FormatState = { pressed: new Set(), unavailable: new Set() };

export const editorText = cva({
  // 16 px: iOS zooms into a field whose text is smaller.
  base: `${EDITOR_HEIGHT} resize-y overflow-hidden text-base/relaxed`,
  variants: { view: { formatted: "font-sans", raw: "font-mono" } },
});

/**
 * The clip's text in one card: the view, Copy and Attach on top, the editor with `overlay` at its
 * bottom left, its size and `saveStatus` (then `checks` at the footer's end), and below them
 * `files`. When the text is too large to save, a banner above says what to do.
 */
export function ClipTextField({
  slug,
  text,
  shared,
  readOnly,
  onEditorElement,
  peerCarets,
  onSelection,
  onAttach,
  toolbarEnd,
  onPasteTooLarge,
  onMoveToFile,
  moving,
  files,
  attach,
  saveStatus,
  checks,
  overlay,
}: {
  slug: string;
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
  onAttach: (files: File[]) => void;
  /** At the toolbar's end, after Attach. */
  toolbarEnd?: ReactNode;
  /** Pasted text that would take the text over the site's `maxTextBytes`; it isn't inserted. */
  onPasteTooLarge: (text: string, maxTextBytes: number) => void;
  onMoveToFile: () => void;
  /** The text is being moved into a file; it leaves the editor once the file is uploaded. */
  moving: boolean;
  /** The clip's files, at the bottom of the card. */
  files?: ReactNode;
  /**
   * Offers to attach files: how many of the site's slots are taken, and whether the clip holds
   * no file and no upload, when the footer says how to attach them. Absent: nothing to attach.
   */
  attach?: { taken: number; empty: boolean };
  /** The save's state, after the text's size. */
  saveStatus?: ReactNode;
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
  const { view, choose } = useTextView(slug, text);
  const formatted = view === "formatted";
  const [link, setLink] = useState<string | null>(null);
  const [formats, setFormats] = useState(NO_FORMATS);
  const applyFormat = useRef<((format: Format) => void) | null>(null);
  const [editorFocused, setEditorFocused] = useState(false);
  const typingOnTouch = useTypingOnTouch();
  const onFormat = (format: Format) => applyFormat.current?.(format);
  // The row over the keyboard, where the toolbar's buttons are out of reach.
  const showsKeyboardRow = !readOnly && editorFocused && typingOnTouch;
  const attachRef = useRef<HTMLButtonElement>(null);
  const keyboardRow = useRef<HTMLDivElement>(null);
  // The last file removed takes the files' section, and the focus in it, away.
  const keepsFocus = useFocusFallback(() => attachRef.current);
  // Unknown limits offer files: the server refuses them on a site that takes none.
  const offersFiles = limits === null || takesFiles(limits);
  // Unknown limits never say full: the server refuses a file past them.
  const filesFull = attach !== undefined && limits !== null && attach.taken >= limits.maxFiles;
  const showsAttachHint = attach?.empty === true && limits !== null && offersFiles && !link;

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
        className={cardVariants({ border: "editor", className: "flex flex-col" })}
        {...keepsFocus}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1.5">
          <div
            role="group"
            aria-label={t.view}
            className="flex items-center gap-0.5 rounded-md bg-muted p-0.5"
          >
            <Button
              variant="segment"
              size="xs"
              aria-pressed={formatted}
              onClick={() => choose("formatted")}
            >
              {formatted && <CheckIcon />}
              {t.formatted}
            </Button>
            <Button
              variant="segment"
              size="xs"
              aria-pressed={!formatted}
              onClick={() => choose("raw")}
            >
              {!formatted && <CheckIcon />}
              {t.raw}
            </Button>
          </div>
          {!readOnly && (
            // Off a touch screen; on one they sit over the keyboard instead (`useTypingOnTouch`).
            <Toolbar
              label={t.formatting}
              className="flex flex-wrap items-center pointer-coarse:hidden"
            >
              <span aria-hidden className="mx-1 h-5 w-px bg-border" />
              <FormatButtons formats={formats} onFormat={onFormat} />
            </Toolbar>
          )}
          <CopyButton
            label={t.copy}
            value={text}
            icon={<CopyIcon />}
            variant="ghost"
            size="xs"
            labelShown="from-sm"
            className="ml-auto"
          />
          {attach && offersFiles && (
            <AttachButton ref={attachRef} disabled={filesFull} onPick={(list) => onAttach(list)} />
          )}
          {toolbarEnd}
        </div>
        <div className="relative flex flex-col">
          <MarkdownEditor
            text={shared}
            formatted={formatted}
            readOnly={readOnly}
            label={t.label}
            placeholder={readOnly ? "" : t.placeholder(offersFiles)}
            onContentElement={onEditorElement}
            onCaretLink={setLink}
            remoteCursors={peerCarets}
            onSelection={(selection) => {
              setEditorFocused(selection !== null);
              onSelection?.(selection);
            }}
            onFormats={setFormats}
            onFormatter={(apply) => {
              applyFormat.current = apply;
            }}
            onPaste={(e, selection) => {
              if (readOnly || !e.clipboardData) return false;
              const paste = pastedAs(e.clipboardData, { text, selection }, limits);
              if (paste.as === "files") onAttach(paste.files);
              else if (paste.as === "file") onPasteTooLarge(paste.pasted, paste.maxTextBytes);
              return paste.as !== "text";
            }}
            // The format row over the keyboard covers the window's bottom from its top down.
            bottomCover={() => {
              const row = keyboardRow.current;
              return row ? window.innerHeight - row.getBoundingClientRect().top : 0;
            }}
            className={editorText({ view })}
          />
          {overlay && <div className="pointer-events-none absolute bottom-3 left-3">{overlay}</div>}
        </div>
        <div className={TEXT_FOOTER}>
          {/* Cut short first, so the save's state and the buttons at the end always fit. */}
          <span className="min-w-0 truncate tabular-nums">
            {t.characters(text.length.toLocaleString(locale), text.length)}
          </span>
          <TextSize text={text} />
          {saveStatus}
          <span aria-hidden className="flex-1" />
          {showsAttachHint && (
            <span className="min-w-0 truncate max-sm:hidden">
              {m.clip.files.dropHint(limits.maxFiles, formatSize(limits.maxFileBytes, locale))}
            </span>
          )}
          {link && (
            <Button
              variant="ghost"
              size="xs"
              title={link}
              // Over the line's border, which its least height counts, so the line doesn't grow.
              className="-my-px shrink-0"
              onClick={() => openLink(link)}
            >
              <LinkIcon />
              <span className="truncate">{t.openLink(siteOf(link))}</span>
            </Button>
          )}
          {checks}
        </div>
        {files}
      </div>
      {showsKeyboardRow && (
        <KeyboardFormatRow formats={formats} onFormat={onFormat} ref={keyboardRow} />
      )}
    </>
  );
}

/** Where a link goes, as a person reads it: the site, or the address mailed. */
function siteOf(href: string) {
  const url = new URL(href);
  return url.protocol === "mailto:" ? url.pathname : url.host;
}
