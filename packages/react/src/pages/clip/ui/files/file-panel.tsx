"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { SealKey } from "#/entities/clip";
import { useSiteLimits, type ClipFile } from "#/shared/api";
import { takesFiles } from "#/shared/config";
import { formatSize, useLocale, useMessages, useSay } from "#/shared/i18n";
import { Button, SegmentedControl, useAnnouncement, useFocusFallback } from "#/shared/ui";
import { FileRow } from "./file-row";
import { clipFileUrlOf } from "../../model/files/file-bytes";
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
  /** The key of the clip, encrypted, its files' own keys are wrapped under; null: unencrypted. */
  clipKey: SealKey | null;
  canEdit: boolean;
  onRetryUpload: (id: string) => void;
  onCancelUpload: (id: string) => void;
  onDelete: (fileId: string) => Promise<unknown>;
  /**
   * The files sent straight between this tab and another device, and their history: how many,
   * and what shows of them; beside the attached files, a switch shows one or the other.
   */
  direct?: { count: number; content: ReactNode };
};

/**
 * The clip's files and uploads, newest first, with preview and download, as the bottom of the
 * text's card. Nothing while there are none: the editor's toolbar offers to attach them.
 */
export function FilePanel({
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
  direct,
}: Props) {
  const t = useMessages().clip.files;
  const transferWords = useMessages().clip.transfer;
  const directCount = direct?.count ?? 0;
  const attachedCount = files.length + uploads.length;
  const [shown, setShown] = useState<"attached" | "direct">("attached");
  // A transfer just added shows at once.
  const seenDirect = useRef(directCount);
  useEffect(() => {
    if (directCount > seenDirect.current) setShown("direct");
    seenDirect.current = directCount;
  }, [directCount]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const limits = useSiteLimits();

  // Removing a file or an upload takes its row, and the focus in it, away; keep focus here.
  const keepsFocus = useFocusFallback(() => headingRef.current);

  if (attachedCount === 0 && directCount === 0) return null;
  const both = attachedCount > 0 && directCount > 0;
  const showsDirect = directCount > 0 && (!both || shown === "direct");
  const showsAttached = !showsDirect;
  // The newest first, where the one just added shows without scrolling.
  const newestFirst = files.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return (
    <section
      className="border-t border-border p-3"
      aria-labelledby={FILES_HEADING_ID}
      {...keepsFocus}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={FILES_HEADING_ID} ref={headingRef} tabIndex={-1} className="text-sm font-medium">
          {t.title}
          {(files.length > 0 || canEdit) && (
            <span className="text-muted-foreground">
              {" "}
              · {slots.held}
              {canEdit && limits && takesFiles(limits) && `/${limits.maxFiles}`}
            </span>
          )}
        </h2>
      </div>

      {both && (
        <div className="mt-3">
          <SegmentedControl
            label={transferWords.filesShown}
            labelHidden
            value={shown}
            options={[
              { value: "attached", label: transferWords.attachedTab(attachedCount) },
              { value: "direct", label: transferWords.directTab(directCount) },
            ]}
            onValueChange={setShown}
          />
        </div>
      )}

      {showsDirect && direct?.content}

      {showsAttached && uploads.length > 0 && (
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

      {showsAttached && files.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {newestFirst.map((f) => (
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
