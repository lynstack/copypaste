"use client";

import { cva } from "@lynstack/class-recipe";
import { useEffect, useId, useState } from "react";
import { openFileMeta, type FileMeta } from "#/entities/clip";
import type { ClipFile } from "#/shared/api";
import { formatSize, useLocale, useMessages, useSay, type ShownWords } from "#/shared/i18n";
import { errorMessage } from "#/shared/lib";
import { Button, ConfirmDeleteButton, Spinner } from "#/shared/ui";
import { FilePreviewPane } from "./file-preview";
import { previewKind } from "../../lib/preview";
import {
  loadFileBytes,
  previewOf,
  saveBytes,
  type FilePreview,
} from "../../model/files/file-bytes";
import { daysFileLasts } from "../../model/files/file-expiry";
import { Countdown } from "../panel/countdown";

/** A file's name and type: being opened under the clip's key, open, or not opened by it. */
type ShownMeta = { kind: "opening" } | { kind: "open"; meta: FileMeta } | { kind: "undecryptable" };

/** A file's name: struck through once the server deleted it, so color isn't the only sign. */
export const fileName = cva({
  base: "truncate text-sm",
  variants: { expired: { true: "text-muted-foreground line-through", false: "" } },
});

/** `useExpiredFiles` tells the row it expired; the countdown's own signal goes unused. */
const ignoreExpiry = () => {};

/**
 * One attached file: its name (decrypted when needed), when it is deleted, preview, download and
 * removal; once `expired`, only its name and that the server deleted it.
 */
export function FileRow({
  slug,
  file,
  expired,
  showsExpiry,
  cryptoKey,
  canEdit,
  onDelete,
}: {
  slug: string;
  file: ClipFile;
  expired: boolean;
  /** Whether to count down to its expiry: not when its clip goes first. */
  showsExpiry: boolean;
  cryptoKey: CryptoKey | null;
  canEdit: boolean;
  onDelete: () => void;
}) {
  const [shown, setShown] = useState<ShownMeta>(
    cryptoKey ? { kind: "opening" } : { kind: "open", meta: { name: file.name, mime: file.mime } },
  );
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownWords>(null);
  const nameId = useId();
  const previewId = useId();
  const m = useMessages();
  const t = m.clip.files;
  const say = useSay();
  const { locale } = useLocale();

  useEffect(() => {
    if (!cryptoKey) return;
    // A name opened under a key or name since replaced must not overwrite the current one.
    let current = true;
    void openFileMeta(cryptoKey, file.name).then((meta) => {
      if (current) setShown(meta ? { kind: "open", meta } : { kind: "undecryptable" });
    });
    return () => {
      current = false;
    };
  }, [cryptoKey, file.name]);

  useEffect(() => {
    return () => {
      if (preview && preview.kind !== "text") URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const loadBytes = () => loadFileBytes(slug, file, cryptoKey);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError({ words: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const meta = shown.kind === "open" ? shown.meta : null;
  // An unreadable name leaves the type the server holds: an encrypted file's generic one.
  const mime = shown.kind === "undecryptable" ? file.mime : (meta?.mime ?? "");
  const nameShown = {
    opening: t.decrypting,
    open: meta?.name || t.unnamed,
    undecryptable: t.undecryptable,
  }[shown.kind];
  const kind = previewKind(mime);

  return (
    <li className="py-2">
      {/* On phones the name gets its own line and the actions wrap below it. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div className="min-w-0 flex-1">
          <p id={nameId} className={fileName({ expired })}>
            {nameShown}
          </p>
          <p className="text-xs text-muted-foreground">
            {expired ? (
              t.deletedAfter(daysFileLasts(file))
            ) : (
              <>
                {formatSize(file.size, locale)}
                {mime && ` · ${mime}`}
                {showsExpiry && (
                  <>
                    {" · "}
                    {t.deletesIn} <Countdown expiresAt={file.expiresAt} onExpire={ignoreExpiry} />
                  </>
                )}
              </>
            )}
          </p>
        </div>
        {!expired && (
          <div className="flex flex-wrap items-center gap-2">
            {busy && <Spinner />}
            {kind && (
              <Button
                variant="outline"
                disabled={busy || shown.kind === "opening"}
                aria-describedby={nameId}
                aria-expanded={preview !== null}
                aria-controls={preview ? previewId : undefined}
                onClick={() =>
                  preview
                    ? setPreview(null)
                    : run(async () => setPreview(previewOf(await loadBytes(), kind, mime)))
                }
              >
                {preview ? t.hide : t.preview}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={busy || shown.kind === "opening"}
              aria-describedby={nameId}
              onClick={() => run(async () => saveBytes(await loadBytes(), meta?.name || t.unnamed))}
            >
              {t.download}
            </Button>
            {canEdit && (
              <ConfirmDeleteButton
                size="sm"
                label={t.remove}
                confirmLabel={t.confirmRemove}
                onConfirm={onDelete}
                describedBy={nameId}
              />
            )}
          </div>
        )}
      </div>
      {error && !expired && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {say(error.words)}
        </p>
      )}
      {preview && !expired && (
        <FilePreviewPane id={previewId} preview={preview} name={meta?.name ?? null} />
      )}
    </li>
  );
}
