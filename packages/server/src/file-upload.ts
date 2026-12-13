import { randomUUID } from "node:crypto";
import { uploadPathOf } from "@copypaste/core/files";
import {
  sealedFileBytes,
  UPLOAD_CONFIRM_SECONDS,
  UPLOAD_URL_TTL_SECONDS,
} from "@copypaste/core/limits";
import {
  findAndCountAppliedRequest,
  registerClipFileAsAuthorized,
  type AppliedRequest,
} from "@copypaste/db/queries";
import type { ClipRef, NewFileRequest } from "@copypaste/protocol/api";
import { findActiveClipWithoutText } from "./active-clip.ts";
import { readBudgetOf, uploadBudgetOf } from "./address-budget.ts";
import { requireRequesterWhoCan } from "./clip-access.ts";
import { requireFileStore } from "./file-store.ts";
import { changeFreshClip } from "./fresh-clip.ts";
import { handle, json, refused, refusedByDatabase } from "./http.ts";
import { once } from "./idempotency.ts";
import { parseNewFileBody, readJson, parseClipRef } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Step 1 of an upload: registers the file and returns an upload link bound to the declared size,
 * to a key of the upload's own (`uploadPathOf`). The browser uploads straight to storage, then
 * confirms with POST /files/[fileId], which copies the upload to the file's own key. A request
 * retried under the `Idempotency-Key` it registered the file under gets that file's id and a
 * link again, while the first link would still be valid. Refused as `filesOff` on a host that
 * runs without a file store.
 */
export const startFileUpload = handle(async (deps: ServerDeps, req: Request) => {
  const ref = parseClipRef(req);
  const file = parseNewFileBody(await readJson(req));
  return once(
    deps,
    req,
    ["register_file"],
    (idempotencyKey) => registerUpload(deps, req, ref, file, idempotencyKey),
    (applied) => replayUpload(deps, req, ref.slug, applied),
  );
});

/**
 * The upload `applied` registered, while still pending and its first link valid, to a request that
 * may still attach files (`requireRequesterWhoCan`, refused otherwise); else null.
 */
async function replayUpload(
  deps: ServerDeps,
  req: Request,
  slug: string,
  applied: AppliedRequest,
): Promise<Response | null> {
  const fileId = (applied.answer as { file_id?: string } | null)?.file_id;
  const clip = await findActiveClipWithoutText(deps, req, slug);
  const file = clip?.id === applied.clipId && clip.clip_files.find((f) => f.id === fileId);
  if (!clip || !file || file.uploaded) return null;
  requireRequesterWhoCan(clip, req, "attachFiles");
  // The window `register_clip_file_as_authorized` replays in: until the link's very end.
  const leftMs = Date.parse(file.created_at) + UPLOAD_URL_TTL_SECONDS * 1000 - Date.now();
  if (leftMs <= 0) return null;
  const seconds = Math.ceil(leftMs / 1000);
  const upload = await requireFileStore(deps).directUpload(
    uploadPathOf(file.storage_path),
    Number(file.size),
    seconds,
  );
  return json({ fileId: file.id, uploadUrl: upload.url, uploadHeaders: upload.headers }, 201);
}

async function registerUpload(
  deps: ServerDeps,
  req: Request,
  ref: ClipRef,
  file: NewFileRequest,
  idempotencyKey: string | null,
) {
  const { name, mime, size, keyId } = file;
  const store = requireFileStore(deps);
  const limits = deps.siteLimits();
  // The schema took any site's largest file; the link is bound to the size, so it holds.
  if (size > sealedFileBytes(limits.maxFileBytes)) throw refused("fileTooLarge");
  const id = randomUUID();
  const {
    outcome: { result, storagePath },
  } = await changeFreshClip(deps, req, ref, "attachFiles", async (clip) => {
    const storagePath = `${clip.id}/${id}`;
    const result = await registerClipFileAsAuthorized(
      deps.db(),
      clip,
      {
        fileId: id,
        storagePath,
        name,
        mime,
        size,
        maxFiles: limits.maxFiles,
        maxStoredBytes: deps.fileStorageLimitBytes(),
        linkWindowSeconds: UPLOAD_URL_TTL_SECONDS,
        confirmBy: new Date(Date.now() + UPLOAD_CONFIRM_SECONDS * 1000),
        // A device that missed an encryption change would store plaintext in an encrypted clip,
        // or ciphertext no device can read.
        keyId,
        // For an encrypted clip and only for one, as the database checks under the clip's lock.
        wrappedKey: file.wrappedKey,
        idempotencyKey: idempotencyKey,
      },
      uploadBudgetOf(deps, req),
    );
    if (typeof result !== "string") throw refusedByDatabase(result);
    return result === "changed" ? "changed" : { result, storagePath };
  });
  // Another copy of this request registered its file while this one waited for the lock.
  if (result === "replayed") {
    const applied =
      idempotencyKey === null
        ? null
        : await findAndCountAppliedRequest(deps.db(), idempotencyKey, readBudgetOf(deps, req));
    const answer =
      applied?.kind === "register_file" ? await replayUpload(deps, req, ref.slug, applied) : null;
    if (answer) return answer;
    throw refused("busy");
  }
  if (result === "gone") throw refused("notFound");
  if (result === "encryption") {
    throw refused("fileEncryptionChanged");
  }
  if (result === "full") {
    throw refused("filesFull");
  }
  if (result === "storageFull") throw refused("storageFull");

  const upload = await store.directUpload(uploadPathOf(storagePath), size, UPLOAD_URL_TTL_SECONDS);
  return json({ fileId: id, uploadUrl: upload.url, uploadHeaders: upload.headers }, 201);
}
