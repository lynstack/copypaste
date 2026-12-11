import { copyPathOf, uploadPathOf } from "@copypaste/core/files";
import { DOWNLOAD_URL_TTL_SECONDS, sealedFileBytes } from "@copypaste/core/limits";
import {
  beginClipFileCopyAsAuthorized,
  confirmClipFileAsAuthorized,
  removeClipFileAsAuthorized,
  removePendingClipFileAsAuthorized,
} from "@copypaste/db/queries";
import { type ClipFileRow, type ClipWithoutText } from "@copypaste/db/rows";
import type { StorageDriver } from "@copypaste/storage/driver";
import { requireActiveClipWithoutText } from "./active-clip.ts";
import { announce } from "./announce.ts";
import { assertCan, requesterOf } from "./clip-access.ts";
import { signedFileUrl, toFile } from "./clip-payloads.ts";
import { requireFileStore } from "./file-store.ts";
import { changeFreshClip } from "./fresh-clip.ts";
import { type FileParams, handle, json, refused } from "./http.ts";
import { deleteQueuedObjects } from "./queued-objects.ts";
import { parseFileId, parseSlug, parseClipRef } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

type Ctx = FileParams;

async function parseParams(req: Request, ctx: Ctx) {
  return { slug: parseSlug(req), fileId: parseFileId((await ctx.params).fileId) };
}

/** A change to a file: the clip it is asked for on (`parseClipRef`), and the file. */
async function parseChange(req: Request, ctx: Ctx) {
  return { ref: parseClipRef(req), fileId: parseFileId((await ctx.params).fileId) };
}

/** The clip's file `fileId`; throws HttpError(404, "fileNotFound") when it holds none. */
function requireFile(clip: Pick<ClipWithoutText, "clip_files">, fileId: string): ClipFileRow {
  const file = clip.clip_files.find((f) => f.id === fileId);
  if (!file) throw refused("fileNotFound");
  return file;
}

/**
 * A signed download URL, valid for `DOWNLOAD_URL_TTL_SECONDS`; refused as `filesOff` on a host
 * that runs without a file store.
 */
export const getFileUrl = handle(async (deps: ServerDeps, req: Request, ctx: Ctx) => {
  const { slug, fileId } = await parseParams(req, ctx);
  const clip = await requireActiveClipWithoutText(deps, req, slug);
  assertCan("readFiles", clip, requesterOf(clip, req));
  const file = requireFile(clip, fileId);
  if (!file.uploaded) throw refused("fileNotFound");
  return json({ url: await signedFileUrl(deps, file.storage_path, DOWNLOAD_URL_TTL_SECONDS) });
});

/**
 * Refuses a pending file `size` bytes long, its upload's or a copy's, when that is more than this
 * site stores: removes its row while still pending and its upload's object, and throws
 * `fileTooLarge`. Returns "changed" when the clip moved off what the removal was authorized
 * against, or a confirmation racing this stored the file (kept, and returned on the next
 * attempt); nothing if it fits.
 */
async function refuseOversized(
  deps: ServerDeps,
  store: StorageDriver,
  clip: ClipWithoutText,
  file: ClipFileRow,
  size: number,
): Promise<"changed" | undefined> {
  if (size <= sealedFileBytes(deps.siteLimits().maxFileBytes)) return undefined;
  const removed = await removePendingClipFileAsAuthorized(deps.db(), clip, file.id);
  if (removed === "changed" || removed === "confirmed") return "changed";
  // Queued at registration, so it goes even if this can't delete it.
  await store.deleteObjects([uploadPathOf(file.storage_path)]);
  throw refused("fileTooLarge");
}

/**
 * Step 2 of an upload: confirms the object arrived in storage, copies it to a key of this
 * confirmation's own (`copyPathOf`), which no link writes and which it queues for deletion
 * first, and records that key as the file's with the copy's size, then deletes the upload's
 * object (its tombstone deletes it later if this can't). One larger than this site stores a file
 * is removed, upload and row, and refused as `fileTooLarge`, unless a confirmation racing this
 * stored it meanwhile (`refuseOversized`): then it is returned as stored. One confirmed already,
 * by an earlier copy of this request or by another racing it, is returned as it is, at the key the
 * first recorded: every copy this request made that no row names is deleted, as is one whose
 * confirmation is refused (the clip or the file gone, the deadline past). A copy whose
 * confirmation failed without a result may be the file's now, so it is left to its tombstone,
 * which a confirmation that committed lifted. Refused as `filesOff` on a host that runs without
 * a file store.
 */
export const confirmFileUpload = handle(async (deps: ServerDeps, req: Request, ctx: Ctx) => {
  const { ref, fileId } = await parseChange(req, ctx);
  const store = requireFileStore(deps);
  /** The keys this request copied the upload to, one per attempt at the change. */
  const copies: string[] = [];
  /** Those the store reported copied: no copy can be written to them later. */
  const answered = new Set<string>();
  /** The upload's own object, once a copy of it was made. */
  let copiedFrom: string | null = null;
  /** The copy whose confirmation has not returned yet: maybe recorded, so never deleted. */
  let unanswered: string | null = null;
  const dropCopiesBut = (kept: string | null) => {
    const unrecorded = copies.filter((key) => key !== kept);
    // No link writes a copy, so one the store reported copied is forgotten once deleted, and
    // stops counting toward the room; one it didn't may still be written, so its tombstone stays.
    const settled = unrecorded.filter((key) => answered.has(key));
    const unsettled = unrecorded.filter((key) => !answered.has(key));
    if (settled.length > 0) deps.after(() => deleteQueuedObjects(deps, settled).then());
    if (unsettled.length > 0) deps.after(() => store.deleteObjects(unsettled).then());
  };
  const confirmation = changeFreshClip(deps, req, ref, "attachFiles", async (clip) => {
    const file = requireFile(clip, fileId);
    let stored = { storagePath: file.storage_path, size: file.size };
    if (!file.uploaded) {
      const uploadPath = uploadPathOf(file.storage_path);
      const uploaded = await store.objectSize(uploadPath);
      if (uploaded === null) throw refused("uploadMissing");
      if ((await refuseOversized(deps, store, clip, file, uploaded)) === "changed") {
        return "changed";
      }
      const copyPath = copyPathOf(file.storage_path, crypto.randomUUID());
      const begun = await beginClipFileCopyAsAuthorized(deps.db(), clip, { id: file.id, copyPath });
      if (begun === "changed") return "changed";
      if (begun === "gone" || begun === "expired") return { status: begun };
      if (begun === "ok") {
        copies.push(copyPath);
        await store.copyObject(uploadPath, copyPath);
        answered.add(copyPath);
        copiedFrom = uploadPath;
        // The copy's size, as the link may have written the upload again since it was measured.
        const size = await store.objectSize(copyPath);
        if (size === null) throw new Error("A copy just made is missing from the store");
        if ((await refuseOversized(deps, store, clip, file, size)) === "changed") {
          return "changed";
        }
        stored = { storagePath: copyPath, size };
      }
    }
    const fileDays = deps.siteLimits().fileLifetimeDays;
    unanswered = stored.storagePath;
    const confirmed = await confirmClipFileAsAuthorized(deps.db(), clip, {
      id: file.id,
      ...stored,
      fileDays,
    });
    unanswered = null;
    return confirmed.status === "changed" ? "changed" : confirmed;
  });
  const { outcome: result, clip } = await confirmation.catch((error: unknown) => {
    dropCopiesBut(unanswered);
    throw error;
  });
  if (result.status !== "ok") {
    dropCopiesBut(null);
    throw refused(result.status === "gone" ? "fileNotFound" : "uploadExpired");
  }
  dropCopiesBut(result.file.storage_path);
  const upload = copiedFrom;
  if (upload !== null) deps.after(() => store.deleteObjects([upload]).then());
  announce(deps, ref.slug, result.announce_on, { event: "changed", payload: {} });
  const moved = { createdAt: clip.created_at, version: result.version };
  return json({ file: toFile(result.file), clip: moved });
});

/**
 * Removes a file, uploaded or pending. An uploaded one's object is deleted once the response is
 * sent (`deleteQueuedObjects`), so its room is free at once; the cleanup deletes it if this can't.
 * Its upload, and a pending one's, stays queued and counted, as its link may still write it. A
 * host that runs without a file store removes the file all the same, its object left queued.
 */
export const removeFile = handle(async (deps: ServerDeps, req: Request, ctx: Ctx) => {
  const { ref, fileId } = await parseChange(req, ctx);
  /** The removed file's object, when it was uploaded. */
  let stored: string | null = null;
  const { outcome: result, clip } = await changeFreshClip(
    deps,
    req,
    ref,
    "attachFiles",
    async (clip) => {
      const file = requireFile(clip, fileId);
      const removed = await removeClipFileAsAuthorized(deps.db(), clip, file.id);
      if (removed.status === "changed") return "changed";
      stored = file.uploaded ? file.storage_path : null;
      return removed;
    },
  );
  if (result.status === "gone") throw refused("fileNotFound");
  const object = stored;
  if (object !== null) deps.after(() => deleteQueuedObjects(deps, [object]).then());
  announce(deps, ref.slug, result.announce_on, { event: "changed", payload: {} });
  return json({ ok: true, clip: { createdAt: clip.created_at, version: result.version } });
});
