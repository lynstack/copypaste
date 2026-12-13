"use client";

import { useRef } from "react";
import {
  admitFiles,
  clipKeys,
  keyChangeBlockedByFiles,
  sealFile,
  shownFileLiveness,
  textFitsSite,
} from "#/entities/clip";
import {
  api,
  ApiError,
  OPAQUE_MIME,
  type ClipFile,
  type ClipRef,
  type MovedClip,
  siteLimits,
} from "#/shared/api";
import { ShownError, type Message } from "#/shared/i18n";
import { serverNow, textFile } from "#/shared/lib";
import { daysFileLasts, fileSlots, heldFiles, useExpiredFiles } from "./file-expiry";
import { useHandedOffUploads } from "./use-handed-off-uploads";
import { useMoveTextToFile } from "./use-move-text-to-file";
import { useRemoveFile } from "./use-remove-file";
import { useUploads, type UploadOne } from "./use-uploads";
import type { ClipSession } from "../session/clip-session";
import type { ClipSnapshot } from "../session/clip-state.types";
import type { KeptBack } from "../session/encryption-changes";
import { createEmptyClip } from "../text/empty-clip";

type UploadOptions = Parameters<UploadOne>[1];

const NO_CLIP_FILES: readonly ClipFile[] = [];

/** What an upload kept back says, by why (`KeptBack`). */
const UPLOAD_KEPT_BACK: Record<KeptBack, Message> = {
  pending: (m) => m.clip.notice.attachWhileEncrypting,
  changed: (m) => m.api.refusals.encryption,
  unshown: (m) => m.api.refusals.deniedAttachFiles,
};

/**
 * Attaches files to the clip (encrypted when the clip is) and removes them. A clip that doesn't
 * exist yet is created first; files handed over from the home page upload once it opens.
 */
export function useClipFiles(session: ClipSession, view: ClipSnapshot) {
  const { state, slug, loader, autosave } = session;

  /**
   * Files shown that passed their expiry since: the server deleted them, the page keeps a row. A
   * burned clip's files stay downloadable to the end of their grace, whatever their own expiry.
   */
  const expiredFiles = useExpiredFiles(view.burned ? NO_CLIP_FILES : view.files, (file) =>
    state.notify((m) => m.clip.notice.fileExpired(daysFileLasts(file)), "info"),
  );

  /**
   * The clip each queued file was dropped on (`ClipRef`): the file waits its turn, and must not
   * be uploaded to a clip made again under the name meanwhile. A retry goes to the clip shown then.
   */
  const droppedOn = useRef(new Map<File, ClipRef>());

  const move = useMoveTextToFile(session);
  const removeFile = useRemoveFile(session);

  const uploads = useUploads({
    uploadOne: (file, options) =>
      upload(file, options).then(
        () => {
          droppedOn.current.delete(file);
          move.uploaded(file);
        },
        (err: unknown) => {
          droppedOn.current.delete(file);
          move.failed(file, options.signal.aborted);
          // The clip moved on: learn its state, so a retry matches it.
          if (err instanceof ApiError && err.clipMovedOn) void loader.reload();
          throw err;
        },
      ),
  });

  const held = heldFiles(view.files, expiredFiles);
  const slots = fileSlots(held, uploads.active);

  async function upload(file: File, { onProgress, signal }: UploadOptions) {
    // Read once: the key may change while the file is sealed.
    const held = state.heldKey;
    const kept = state.encryption.keptBack(held?.key ?? null, held?.keyId ?? null);
    if (kept) throw new ShownError(UPLOAD_KEPT_BACK[kept]);
    const mime = file.type || OPAQUE_MIME;
    const clip = droppedOn.current.get(file) ?? session.clipShown;
    if (!clip) throw new ShownError((m) => m.clip.notice.filesNoClip);
    // Each file under a key of its own, wrapped under the clip's: a new clip key keeps the file.
    const fileKey = held && (await clipKeys.newFileKey(held));
    const sealed = await sealFile(fileKey, { name: file.name, mime }, file);
    // Progress counts the bytes sent, ciphertext when encrypted: show it against the file's size.
    const scaled = (sent: number) => onProgress(Math.round((sent / sealed.body.size) * file.size));
    const answer = await api.uploadFile(clip, sealed.meta, sealed.body, {
      onProgress: scaled,
      signal,
    });
    await takeAttached(answer);
  }

  /**
   * Shows an attached file, in the session's queue: a fetch read before it was attached and
   * taken first leaves it out, and one read after already holds it.
   */
  function takeAttached({ file, clip }: { file: ClipFile; clip: MovedClip }) {
    return state.serialize(async () => {
      state.updateFiles((prev) => (prev.some((f) => f.id === file.id) ? prev : [...prev, file]));
      state.advanceIfNextVersion(clip);
    });
  }

  /**
   * Attaches `list`, creating the clip first if needed; false if nothing was queued. Says what it
   * skips, and of a file too large, `tooBigWhy` after.
   */
  async function uploadFiles(list: File[], tooBigWhy: Message | null = null): Promise<boolean> {
    if (!view.editing || list.length === 0) return false;
    const { admitted: ok, problem } = admitFiles(list, slots.taken, siteLimits.get(), tooBigWhy);
    if (problem) state.notify(problem);
    if (ok.length === 0) return false;

    if (!state.clip) {
      const { text } = state.doc;
      // Text that can't be saved, none or too much, creates the clip empty, only if the name is
      // free: an empty create must never replace text another device created the clip with.
      if (text && textFitsSite(text, siteLimits.get())) await autosave.saveNow();
      // Taken: `createEmptyClip` has said why.
      else if ((await createEmptyClip(session)) === "taken") return false;
    }
    const droppedOnClip = session.clipShown;
    if (!droppedOnClip) {
      state.notify((m) => m.clip.notice.filesNoClip);
      return false;
    }
    for (const file of ok) droppedOn.current.set(file, droppedOnClip);
    uploads.enqueue(ok);
    return true;
  }

  /** Attaches pasted text over the site's `maxTextBytes` as a file instead. */
  async function attachPastedText(text: string, maxTextBytes: number) {
    const file = textFile(text);
    // When it can't be attached, `uploadFiles` has said why.
    if (!(await uploadFiles([file]))) return;
    state.notify((m) => m.clipCommon.pastedAsFile(file.name, maxTextBytes), "info");
  }

  useHandedOffUploads(slug, view.phase.kind === "ready" && view.clip !== null, uploadFiles);

  return {
    uploads,
    /** Files held, past their expiry left out, and with uploads under way (`fileSlots`). */
    slots,
    /** Whether the files held or under way keep the clip's key (`keyChangeBlockedByFiles`). */
    keyChangeBlocked: keyChangeBlockedByFiles(held.map(shownFileLiveness), {
      now: serverNow(),
      uploading: uploads.active,
    }),
    uploadFiles,
    attachPastedText,
    /** Moves the editor's text into an attached file (`useMoveTextToFile`). */
    moveTextToFile: () => move.moveTextToFile(uploadFiles),
    moving: move.moving,
    removeFile,
    expiredFiles,
  };
}
