import { openFileStream } from "#/entities/clip";
import { api, type ClipFile } from "#/shared/api";
import { plainFileBytes } from "#/shared/config";
import type { StreamedFile } from "#/shared/download";
import { ShownError } from "#/shared/i18n";
import { TEXT_PREVIEW_BYTES, type PreviewKind } from "../../lib/preview";

/** A file's preview: an object URL of an image or PDF, or the head of a text. */
export type FilePreview =
  { kind: "image" | "pdf"; url: string } | { kind: "text"; text: string; truncated: boolean };

/** A download link the API signs for a clip's file, by the file's id. */
export type FileUrlOf = (fileId: string) => Promise<string>;

/** The download links of the clip `slug`'s files, by its name. */
export const clipFileUrlOf =
  (slug: string): FileUrlOf =>
  async (fileId) =>
    (await api.fileUrl(slug, fileId)).url;

/** A file's bytes as they arrive, decrypted when its clip is encrypted: `size` in all. */
export type OpenedFile = Pick<StreamedFile, "size" | "stream">;

/**
 * `file`'s bytes as they arrive from storage, by its link from the reveal or one `urlOf` gets
 * signed, decrypted chunk by chunk under `cryptoKey` when the clip is encrypted (null:
 * unencrypted). Throws a `ShownError` when storage refuses it; the stream errors once bytes prove
 * not to open under the key.
 */
export async function openFile(
  urlOf: FileUrlOf,
  file: ClipFile,
  cryptoKey: CryptoKey | null,
): Promise<OpenedFile> {
  const url = file.url ?? (await urlOf(file.id));
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new ShownError((m) => m.clip.files.downloadFailed);
  return cryptoKey
    ? { size: plainFileBytes(file.size), stream: openFileStream(cryptoKey, res.body) }
    : { size: file.size, stream: res.body };
}

/** All of `opened`'s bytes, held whole, for a preview. */
export const wholeFile = (opened: OpenedFile): Promise<ArrayBuffer> =>
  new Response(opened.stream).arrayBuffer();

/**
 * The preview of `kind` of a file's `bytes` of type `mime`: a text's first `TEXT_PREVIEW_BYTES`,
 * or an object URL, which the caller revokes.
 */
export function previewOf(bytes: ArrayBuffer, kind: PreviewKind, mime: string): FilePreview {
  if (kind === "text") {
    const head = bytes.slice(0, TEXT_PREVIEW_BYTES);
    const truncated = bytes.byteLength > TEXT_PREVIEW_BYTES;
    return { kind, text: new TextDecoder().decode(head), truncated };
  }
  // Only allow-listed types reach here; the blob carries exactly that type.
  const type = kind === "pdf" ? "application/pdf" : mime;
  return { kind, url: URL.createObjectURL(new Blob([bytes], { type })) };
}
