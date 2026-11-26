import { OPAQUE_MIME } from "@copypaste/core/files";
import { CLIP_SUBROUTES, clipFileRoute } from "@copypaste/core/paths";
import {
  type ClipFile,
  type ClipRef,
  FileResponse,
  type MovedClip,
  NewFileResponse,
} from "@copypaste/protocol/api";
import type * as v from "valibot";
import { naming, onClip } from "./clip-headers.ts";
import type { Upload } from "./upload.ts";
import { sendUntilAnswered, type Resending } from "../outbox/outbox.ts";

/** A call of the clip API about `slug` at `path`, its answer checked against `schema`. */
type ClipCall = <S extends v.GenericSchema>(
  slug: string,
  path: string,
  schema: S,
  init?: RequestInit,
) => Promise<v.InferOutput<S>>;

/** What `uploadFile` calls: the clip API, a file's withdrawal, and the put to storage. */
export type UploadFileDeps = {
  clipCall: ClipCall;
  removeFile: (clip: ClipRef, fileId: string) => Promise<unknown>;
  upload: Upload;
};

/** What `uploadFile` is told besides the file: progress, a cancel, and how to resend. */
export type UploadFileOptions = {
  onProgress?: (loaded: number) => void;
  signal?: AbortSignal;
  resending?: Omit<Resending, "signal">;
};

/**
 * Uploads straight to storage. Progress is in bytes; `signal` rejects with an AbortError. The
 * registration and the confirmation each go again while their answer may be lost
 * (`sendUntilAnswered`): the registration under one key, which the server answers with the same
 * file, and the confirmation as it is, which the server takes once; each as `resending` says
 * (its defaults: `sendUntilAnswered`'s).
 *
 * Once registered, a failed or cancelled put, or a confirmation refused or out of resends (one
 * that may have landed, too), withdraws the file before rethrowing: `removeFile` in the
 * background, sent until answered for `RESEND_FOR_MS`, neither as `resending` says nor stopped by
 * `signal`, while this client's page or process lives.
 */
export async function uploadFile(
  { clipCall, removeFile, upload }: UploadFileDeps,
  clip: ClipRef,
  meta: { name: string; mime: string; salt: string | null },
  body: Blob,
  options: UploadFileOptions = {},
): Promise<{ file: ClipFile; clip: MovedClip }> {
  const { signal } = options;
  const resending = { ...options.resending, signal };
  const registered = await sendUntilAnswered(
    (idempotencyKey) =>
      clipCall(clip.slug, CLIP_SUBROUTES.files, NewFileResponse, {
        method: "POST",
        headers: naming(clip, { idempotencyKey }),
        body: JSON.stringify({ ...meta, size: body.size }),
        signal,
      }),
    resending,
  );
  const { fileId, uploadUrl, uploadHeaders } = registered;
  try {
    await upload(
      uploadUrl,
      body,
      { "content-type": meta.mime || OPAQUE_MIME, ...uploadHeaders },
      options,
    );
    return await sendUntilAnswered(
      () =>
        clipCall(clip.slug, clipFileRoute(fileId), FileResponse, {
          method: "POST",
          headers: onClip(clip),
          signal,
        }),
      resending,
    );
  } catch (err) {
    // A pending file holds a file slot and blocks encryption changes until its confirm deadline
    // (`clip_file_is_live`, `UPLOAD_CONFIRM_SECONDS` after registration): withdrawn until
    // answered, even offline for a while, and even once the upload was cancelled (so without
    // its `signal`).
    sendUntilAnswered(() => removeFile(clip, fileId)).catch(() => {});
    throw err;
  }
}
