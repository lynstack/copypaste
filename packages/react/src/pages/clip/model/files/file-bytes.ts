import { api, OPAQUE_MIME, type ClipFile } from "#/shared/api";
import { decryptBytes } from "#/shared/crypto";
import { ShownError } from "#/shared/i18n";
import { TEXT_PREVIEW_BYTES, type PreviewKind } from "../../lib/preview";

/** A file's preview: an object URL of an image or PDF, or the head of a text. */
export type FilePreview =
  { kind: "image" | "pdf"; url: string } | { kind: "text"; text: string; truncated: boolean };

/**
 * Downloads `file` of the clip `slug`, by its link from the reveal or one the API signs, and
 * decrypts it under `cryptoKey` when the clip is encrypted (null: plain). Throws a `ShownError`
 * when storage refuses it.
 */
export async function loadFileBytes(
  slug: string,
  file: ClipFile,
  cryptoKey: CryptoKey | null,
): Promise<ArrayBuffer> {
  const url = file.url ?? (await api.fileUrl(slug, file.id)).url;
  const res = await fetch(url);
  if (!res.ok) throw new ShownError((m) => m.clip.files.downloadFailed);
  const buf = await res.arrayBuffer();
  return cryptoKey ? decryptBytes(cryptoKey, new Uint8Array(buf)) : buf;
}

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

/** How long a download's object URL outlives its click, for the browser to start saving it. */
const DOWNLOAD_URL_MS = 10_000;

/** Has the browser save `bytes` as `name`. */
export function saveBytes(bytes: ArrayBuffer, name: string) {
  // A generic type: the `download` attribute saves it, it is never rendered.
  const blob = new Blob([bytes], { type: OPAQUE_MIME });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), DOWNLOAD_URL_MS);
}
