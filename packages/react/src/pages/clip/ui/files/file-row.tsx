"use client";

import { cva } from "@lynstack/class-recipe";
import { DownloadIcon } from "@lynstack/gom-react/icons/download";
import { EyeIcon } from "@lynstack/gom-react/icons/eye";
import { EyeOffIcon } from "@lynstack/gom-react/icons/eye-off";
import { useEffect, useId, useState } from "react";
import { clipKeys, openFileMeta, type FileMeta, type SealKey } from "#/entities/clip";
import { useSiteLimits, type ClipFile } from "#/shared/api";
import { takesFiles } from "#/shared/config";
import { saveStream } from "#/shared/download";
import {
  formatPercent,
  formatSize,
  useLocale,
  useMessages,
  useSay,
  type ShownWords,
} from "#/shared/i18n";
import { errorMessage, fileKind, type FileKind } from "#/shared/lib";
import { Button, ConfirmDeleteButton, Spinner, useAnnouncement } from "#/shared/ui";
import { FilePreviewPane } from "./file-preview";
import { FileTile } from "./file-tile";
import { previewKind } from "../../lib/preview";
import {
  openFile,
  previewOf,
  wholeFile,
  type FilePreview,
  type FileUrlOf,
} from "../../model/files/file-bytes";
import { daysFileLasts } from "../../model/files/file-expiry";
import { Countdown } from "../panel/countdown";

/** A file's name and type: being opened under its own key, open, or not opened by it. */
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
  fileUrlOf,
  file,
  expired,
  showsExpiry,
  clipKey,
  canEdit,
  onDelete,
}: {
  /** Where its download link comes from: by the clip's name, or by a link to it. */
  fileUrlOf: FileUrlOf;
  file: ClipFile;
  expired: boolean;
  /** Whether to count down to its expiry: not when its clip goes first. */
  showsExpiry: boolean;
  /**
   * The key of the clip, encrypted, the file's own key is wrapped under; null: an unencrypted clip.
   */
  clipKey: SealKey | null;
  canEdit: boolean;
  /** Removes the file; its button is out of reach until the promise settles. */
  onDelete: () => Promise<unknown>;
}) {
  const [shown, setShown] = useState<ShownMeta>(
    clipKey ? { kind: "opening" } : { kind: "open", meta: { name: file.name, mime: file.mime } },
  );
  const limits = useSiteLimits();
  // A file stored before the site stopped taking them: the server refuses to hand it out.
  // Unknown limits offer it: the server refuses on a site that takes none.
  const opens = limits === null || takesFiles(limits);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [busy, setBusy] = useState(false);
  // How much of the download in flight was read, in whole percent; null: none is.
  const [downloaded, setDownloaded] = useState<number | null>(null);
  const [error, setError] = useState<ShownWords>(null);
  const nameId = useId();
  const previewId = useId();
  const m = useMessages();
  const t = m.clip.files;
  const say = useSay();
  const { locale } = useLocale();
  const errorShown = error && !expired ? say(error.words) : "";
  // Read wherever focus is, the clip's sheet open over the page or not.
  useAnnouncement(errorShown, { politeness: "assertive" });

  const { name: sealedName, wrappedKey } = file;
  useEffect(() => {
    if (!clipKey) return;
    // A name opened under a key or name since replaced must not overwrite the current one.
    let current = true;
    void clipKeys
      .fileKeyOf(clipKey, { wrappedKey })
      .then((fileKey) => openFileMeta(fileKey, sealedName))
      .catch(() => null)
      .then((meta) => {
        if (current) setShown(meta ? { kind: "open", meta } : { kind: "undecryptable" });
      });
    return () => {
      current = false;
    };
  }, [clipKey, sealedName, wrappedKey]);

  useEffect(() => {
    return () => {
      if (preview && preview.kind !== "text") URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const open = async () =>
    openFile(fileUrlOf, file, clipKey && (await clipKeys.fileKeyOf(clipKey, file)));
  const loadBytes = async () => wholeFile(await open());
  const download = async (name: string) => {
    const opened = await open();
    const percent = (loaded: number) =>
      opened.size > 0 ? Math.floor((100 * loaded) / opened.size) : 100;
    setDownloaded(0);
    try {
      await saveStream({ ...opened, name }, (loaded) => setDownloaded(percent(loaded)));
    } finally {
      setDownloaded(null);
    }
  };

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
  const kindWords = ({ kind: named, ext }: FileKind) => t.kinds[named](ext);

  return (
    <li className="py-2">
      {/* One line in a narrow column too: there the actions show their icons alone, still read. */}
      <div className="flex items-center gap-3">
        <FileTile file={fileKind(meta?.name ?? "", mime)} />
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
                {` · ${kindWords(fileKind(meta?.name ?? "", mime))}`}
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
          <div className="flex shrink-0 items-center gap-0.5">
            {busy && <Spinner />}
            {downloaded !== null && (
              <span aria-hidden className="text-xs text-muted-foreground tabular-nums">
                {formatPercent(downloaded, locale)}
              </span>
            )}
            {opens && kind && (
              <Button
                variant="ghost"
                size="xs"
                busy={busy}
                disabled={shown.kind === "opening"}
                aria-describedby={nameId}
                aria-expanded={preview !== null}
                aria-controls={preview ? previewId : undefined}
                onClick={() =>
                  preview
                    ? setPreview(null)
                    : run(async () => setPreview(previewOf(await loadBytes(), kind, mime)))
                }
              >
                {preview ? <EyeOffIcon className="size-3.5" /> : <EyeIcon className="size-3.5" />}
                <span className="@max-xl:sr-only">{preview ? t.hide : t.preview}</span>
              </Button>
            )}
            {opens && (
              <Button
                variant="ghost"
                size="xs"
                busy={busy}
                disabled={shown.kind === "opening"}
                aria-describedby={nameId}
                onClick={() => run(() => download(meta?.name || t.unnamed))}
              >
                <DownloadIcon className="size-3.5" />
                <span className="@max-xl:sr-only">{t.download}</span>
              </Button>
            )}
            {canEdit && (
              <ConfirmDeleteButton
                look="ghost"
                size="xs"
                label={t.remove}
                confirmLabel={t.confirmRemove}
                onConfirm={onDelete}
                describedBy={nameId}
                labelClassName="@max-xl:sr-only"
              />
            )}
          </div>
        )}
      </div>
      {!opens && !expired && <p className="mt-1 text-xs text-muted-foreground">{t.cantOpen}</p>}
      {errorShown && <p className="mt-1 text-xs text-destructive">{errorShown}</p>}
      {preview && !expired && (
        <FilePreviewPane id={previewId} preview={preview} name={meta?.name ?? null} />
      )}
    </li>
  );
}
