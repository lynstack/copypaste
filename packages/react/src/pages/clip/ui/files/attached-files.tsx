"use client";

import { PaperclipIcon } from "@lynstack/gom-react/icons/paperclip";
import { useRef } from "react";
import type { SealKey } from "#/entities/clip";
import { useSiteLimits, type ClipFile } from "#/shared/api";
import { takesFiles } from "#/shared/config";
import { formatSize, useLocale, useMessages, useSay } from "#/shared/i18n";
import { Button, useAnnouncement } from "#/shared/ui";
import { AttachButton } from "./attach-button";
import { EmptyNote, FileColumn, useShownRows } from "./file-column";
import { FileRow } from "./file-row";
import { clipFileUrlOf } from "../../model/files/file-bytes";
import type { FileSlots } from "../../model/files/file-expiry";
import type { Upload } from "../../model/files/use-uploads";

/** The column's heading, where focus goes when something moves into the files. */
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
  /** The key of the clip, encrypted, its files' own keys are wrapped under; null: unencrypted. */
  clipKey: SealKey | null;
  canEdit: boolean;
  onRetryUpload: (id: string) => void;
  onCancelUpload: (id: string) => void;
  onDelete: (fileId: string) => Promise<unknown>;
  /** Picks files to attach, from the heading's button; absent: none can be attached here. */
  onAttach?: (files: File[]) => void;
  /** Files are dragged over the page, which attaches them where they drop. */
  dropping: boolean;
};

/**
 * The files card's column of the clip's attached files: its heading, with Attach while files can
 * be attached; the uploads, then the files newest first, with preview and download; and a line
 * of the site's limits, or that the clip is full. While it holds none, a note says how to attach
 * them.
 */
export function AttachedFiles({
  slug,
  files,
  expiredFiles,
  slots,
  clipExpiresAt,
  uploads,
  clipKey,
  canEdit,
  onRetryUpload,
  onCancelUpload,
  onDelete,
  onAttach,
  dropping,
}: Props) {
  const m = useMessages();
  const t = m.clip.files;
  const { locale } = useLocale();
  const limits = useSiteLimits();
  const counts = limits !== null && takesFiles(limits);
  // Unknown limits offer files: the server refuses them on a site that takes none.
  const attaches = canEdit && (limits === null || counts);
  // Unknown limits never say full: the server refuses a file past them.
  const full = limits !== null && slots.taken >= limits.maxFiles;
  // The newest first, where the one just added shows without scrolling.
  const newestFirst = files.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const { shown, toggle } = useShownRows(newestFirst.length);
  const empty = files.length === 0 && uploads.length === 0;
  const dropHere = canEdit && dropping;
  const limitsLine = counts
    ? t.dropHint(limits.maxFiles, formatSize(limits.maxFileBytes, locale))
    : t.dropAnywhere;

  // Out of `title`, whose strings the words rule takes for words a person reads.
  const heading = (
    <>
      {attaches ? t.attached : t.title}{" "}
      <span className="font-normal text-muted-foreground">
        · {canEdit ? slots.held : files.length}
        {attaches && counts && `/${limits.maxFiles}`}
      </span>
    </>
  );

  return (
    <FileColumn
      headingId={FILES_HEADING_ID}
      title={heading}
      action={onAttach && <AttachButton disabled={full} onPick={onAttach} />}
      hint={canEdit && !empty && (full ? t.full(slots.taken) : limitsLine)}
      dropping={dropHere}
    >
      {empty && canEdit && (
        <EmptyNote icon={<PaperclipIcon />} dropping={dropHere}>
          {dropHere ? m.clip.editor.dropFiles : limitsLine}
        </EmptyNote>
      )}

      {uploads.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t.uploads}>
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
        <ul className="divide-y divide-border">
          {newestFirst.slice(0, shown).map((f) => (
            <FileRow
              key={f.id}
              fileUrlOf={clipFileUrlOf(slug)}
              file={f}
              expired={expiredFiles.has(f.id)}
              showsExpiry={expiresBeforeClip(f, clipExpiresAt)}
              clipKey={clipKey}
              canEdit={canEdit}
              onDelete={() => onDelete(f.id)}
            />
          ))}
        </ul>
      )}
      {toggle}
    </FileColumn>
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
  const failure = t.uploadFailed(upload.error ? say(upload.error) : m.common.somethingWrong);
  // Read wherever focus is, the clip's sheet open over the page or not.
  useAnnouncement(failed ? failure : "", { politeness: "assertive" });
  return (
    <li className="flex items-center gap-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="truncate">{upload.name}</p>
        {failed ? (
          <p className="text-xs text-destructive">{failure}</p>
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
