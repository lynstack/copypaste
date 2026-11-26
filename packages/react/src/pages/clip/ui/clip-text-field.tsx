"use client";

import { cva } from "@lynstack/class-recipe";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { pastedAs, TextSize, textOverLimit } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import {
  MarkdownEditor,
  openLink,
  type LocalSelection,
  type RemoteCursor,
  type TextSource,
} from "#/shared/editor";
import { useLocale, useMessages } from "#/shared/i18n";
import {
  Banner,
  Button,
  cardVariants,
  CheckIcon,
  CopyButton,
  CopyIcon,
  LinkIcon,
  Spinner,
} from "#/shared/ui";
import { FILES_HEADING_ID } from "./files/file-panel";
import { TEXT_FOOTER } from "./layout";
import { useTextView } from "../model/text/use-text-view";

export const editorText = cva({
  // 16 px: iOS zooms into a field whose text is smaller.
  base: "h-[45vh] min-h-[45vh] resize-y overflow-hidden text-base/relaxed",
  variants: { view: { formatted: "font-sans", raw: "font-mono" } },
});

/**
 * The clip's text in one card: the view and Copy on top, the editor, its size, and below them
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
  onPasteTooLarge,
  onMoveToFile,
  moving,
  files,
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
  /** Pasted text that would take the text over the site's `maxTextBytes`; it isn't inserted. */
  onPasteTooLarge: (text: string, maxTextBytes: number) => void;
  onMoveToFile: () => void;
  /** The text is being moved into a file; it leaves the editor once the file is uploaded. */
  moving: boolean;
  /** The clip's files, at the bottom of the card. */
  files?: ReactNode;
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
        // The save status announces it; an alert would interrupt typing.
        <Banner tone="danger" announced>
          <span>{t.tooLarge(overLimit)}</span>
          {/* aria-disabled, not disabled: disabling the focused button would drop the focus. */}
          <Button
            variant="outline"
            aria-disabled={moving}
            onClick={() => {
              if (moving) return;
              movedFrom.current = true;
              onMoveToFile();
            }}
          >
            {moving && <Spinner />}
            {moving ? t.moving : m.clipCommon.moveToFile}
          </Button>
        </Banner>
      )}

      <div className={cardVariants({ border: "editor", className: "flex flex-col" })}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1.5">
          <div role="group" aria-label={t.view} className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="xs"
              aria-pressed={formatted}
              onClick={() => choose("formatted")}
            >
              {formatted && <CheckIcon />}
              {t.formatted}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              aria-pressed={!formatted}
              onClick={() => choose("raw")}
            >
              {!formatted && <CheckIcon />}
              {t.raw}
            </Button>
          </div>
          <CopyButton
            label={t.copy}
            value={text}
            icon={<CopyIcon />}
            variant="ghost"
            size="xs"
            labelShown="from-sm"
            className="ml-auto"
          />
        </div>
        <MarkdownEditor
          text={shared}
          formatted={formatted}
          readOnly={readOnly}
          label={t.label}
          placeholder={readOnly ? "" : t.placeholder}
          onContentElement={onEditorElement}
          onCaretLink={setLink}
          remoteCursors={peerCarets}
          onSelection={onSelection}
          onPaste={(e, selection) => {
            if (readOnly || !e.clipboardData) return false;
            const paste = pastedAs(e.clipboardData, { text, selection }, limits);
            if (paste.as === "files") onAttach(paste.files);
            else if (paste.as === "file") onPasteTooLarge(paste.pasted, paste.maxTextBytes);
            return paste.as !== "text";
          }}
          className={editorText({ view })}
        />
        <div className={TEXT_FOOTER}>
          <span className="tabular-nums">
            {t.characters(text.length.toLocaleString(locale), text.length)}
          </span>
          <TextSize text={text} />
          {link && (
            <Button
              variant="ghost"
              size="xs"
              title={link}
              // Over the line's border, which its least height counts, so the line doesn't grow.
              className="-my-px ml-auto"
              onClick={() => openLink(link)}
            >
              <LinkIcon />
              <span className="truncate">{t.openLink(siteOf(link))}</span>
            </Button>
          )}
        </div>
        {files}
      </div>
    </>
  );
}

/** Where a link goes, as a person reads it: the site, or the address mailed. */
function siteOf(href: string) {
  const url = new URL(href);
  return url.protocol === "mailto:" ? url.pathname : url.host;
}
