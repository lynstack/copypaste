"use client";

import { formatSize, useLocale, useMessages } from "#/shared/i18n";
import { TEXT_PREVIEW_BYTES } from "../../lib/preview";
import type { FilePreview } from "../../model/files/file-bytes";

/** A file's `preview` under its row: the image, the PDF, or the head of its text. */
export function FilePreviewPane({
  id,
  preview,
  name,
}: {
  id: string;
  preview: FilePreview;
  /** The file's name, for the image's text and the frame's title; null while unknown. */
  name: string | null;
}) {
  const t = useMessages().clip.files;
  const { locale } = useLocale();
  return (
    <div id={id} className="mt-2 overflow-hidden rounded-lg border border-border">
      {preview.kind === "image" && (
        <img src={preview.url} alt={name ?? ""} className="mx-auto max-h-[70vh]" />
      )}
      {preview.kind === "pdf" && (
        <iframe src={preview.url} title={name ?? undefined} className="h-[70vh] w-full" />
      )}
      {preview.kind === "text" && (
        <>
          <pre className="max-h-[50vh] overflow-auto p-3 font-mono text-xs">{preview.text}</pre>
          {preview.truncated && (
            <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
              {t.truncated(formatSize(TEXT_PREVIEW_BYTES, locale))}
            </p>
          )}
        </>
      )}
    </div>
  );
}
