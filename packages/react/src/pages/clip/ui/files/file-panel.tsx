"use client";

import { useLayoutEffect, useRef } from "react";
import { useSiteLimits, type ClipFile } from "#/shared/api";
import { formatSize, useLocale, useMessages, useSay } from "#/shared/i18n";
import { Button, PaperclipIcon } from "#/shared/ui";
import { FileRow } from "./file-row";
import type { FileSlots } from "../../model/files/file-expiry";
import type { Upload } from "../../model/files/use-uploads";

/** The panel's heading, where focus goes when something moves into the panel. */
export const FILES_HEADING_ID = "files-heading";

type Props = {
  slug: string;
  files: ClipFile[];
  /** Ids of `files` past their expiry: kept on screen as deleted. */
  expiredFiles: ReadonlySet<string>;
  /** The slots the site's file limit counts (`useClipFiles`). */
  slots: FileSlots;
  /** When the clip itself expires; null while it is kept while in use. */
  clipExpiresAt: string | null;
  uploads: Upload[];
  /** Set when the clip is encrypted; used to decrypt names and bytes. */
  cryptoKey: CryptoKey | null;
  canEdit: boolean;
  onPick: (files: File[]) => void;
  onRetryUpload: (id: string) => void;
  onCancelUpload: (id: string) => void;
  onDelete: (fileId: string) => void;
};

/**
 * The clip's files and uploads, with preview and download, as the bottom of the text's card.
 * Hidden when read-only and empty.
 */
export function FilePanel({
  slug,
  files,
  expiredFiles,
  slots,
  clipExpiresAt,
  uploads,
  cryptoKey,
  canEdit,
  onPick,
  onRetryUpload,
  onCancelUpload,
  onDelete,
}: Props) {
  const t = useMessages().clip.files;
  const { locale } = useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastFocused = useRef<Element | null>(null);
  const limits = useSiteLimits();
  // Unknown limits never say full: the server refuses a file past them.
  const full = limits !== null && slots.taken >= limits.maxFiles;

  // Removing a file or an upload takes its row, and the focus in it, away; keep focus here.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (lastFocused.current?.isConnected === false && (!active || active === document.body)) {
      headingRef.current?.focus();
    }
  }, [files, uploads]);

  if (!canEdit && files.length === 0) return null;

  return (
    <section
      className="border-t border-border p-3"
      aria-labelledby={FILES_HEADING_ID}
      onFocus={(e) => {
        lastFocused.current = e.target;
      }}
      onBlur={(e) => {
        // Focus moved on by the user, not taken by a removed row.
        if (e.target.isConnected && !e.currentTarget.contains(e.relatedTarget)) {
          lastFocused.current = null;
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={FILES_HEADING_ID} ref={headingRef} tabIndex={-1} className="text-sm font-medium">
          {t.title}
          {(files.length > 0 || canEdit) && (
            <span className="text-muted-foreground">
              {" "}
              · {slots.held}
              {canEdit && limits && `/${limits.maxFiles}`}
            </span>
          )}
        </h2>
        {canEdit && (
          <>
            <Button variant="outline" disabled={full} onClick={() => inputRef.current?.click()}>
              <PaperclipIcon />
              {t.attach}
            </Button>
            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) onPick(Array.from(e.target.files));
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>

      {canEdit && limits && files.length === 0 && uploads.length === 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t.empty(limits.maxFiles, formatSize(limits.maxFileBytes, locale))}
        </p>
      )}

      {uploads.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2" aria-label={t.uploads}>
          {uploads.map((u) => (
            <UploadRow
              key={u.id}
              upload={u}
              onRetry={() => onRetryUpload(u.id)}
              onCancel={() => onCancelUpload(u.id)}
            />
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {files.map((f) => (
            <FileRow
              key={f.id}
              slug={slug}
              file={f}
              expired={expiredFiles.has(f.id)}
              showsExpiry={expiresBeforeClip(f, clipExpiresAt)}
              cryptoKey={cryptoKey}
              canEdit={canEdit}
              onDelete={() => onDelete(f.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Whether a file goes before its clip does, so its own expiry is worth showing. */
const expiresBeforeClip = (file: ClipFile, clipExpiresAt: string | null) =>
  clipExpiresAt === null || Date.parse(file.expiresAt) < Date.parse(clipExpiresAt);

function UploadRow({
  upload,
  onRetry,
  onCancel,
}: {
  upload: Upload;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const m = useMessages();
  const t = m.clip.files;
  const say = useSay();
  const { locale } = useLocale();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const percent = upload.size > 0 ? Math.round((upload.loaded / upload.size) * 100) : 0;
  const failed = upload.state === "failed";
  return (
    <li className="flex items-center gap-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="truncate">{upload.name}</p>
        {failed ? (
          <p className="text-xs text-destructive" role="alert">
            {t.uploadFailed(upload.error ? say(upload.error) : m.common.somethingWrong)}
          </p>
        ) : (
          <div className="mt-1 flex items-center gap-2">
            <div
              role="progressbar"
              aria-label={t.uploading(upload.name)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-border"
            >
              <div
                className="h-full bg-primary transition-[width]"
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="w-24 text-right text-xs text-muted-foreground tabular-nums">
              {upload.state === "queued"
                ? t.waiting
                : `${formatSize(upload.loaded, locale)} · ${percent}%`}
            </span>
          </div>
        )}
      </div>
      {failed && (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            // The Retry button goes away; focus stays on the row's other button.
            cancelRef.current?.focus();
            onRetry();
          }}
        >
          {m.common.retry}
        </Button>
      )}
      <Button ref={cancelRef} variant="ghost" size="xs" onClick={onCancel}>
        {failed ? m.common.dismiss : m.common.cancel}
      </Button>
    </li>
  );
}
