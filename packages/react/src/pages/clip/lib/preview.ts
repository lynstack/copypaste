/**
 * How an uploaded file may be previewed. File types come from the uploader, so only formats that
 * can't run script qualify; SVG and HTML would execute on this origin from a blob: URL.
 */
export type PreviewKind = "image" | "pdf" | "text";

const RASTER_IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

/** The preview for a MIME type (parameters ignored), or `null` for download only. */
export function previewKind(mime: string): PreviewKind | null {
  const [type = ""] = mime.toLowerCase().split(";");
  const essence = type.trim();
  if (RASTER_IMAGES.has(essence)) return "image";
  if (essence === "application/pdf") return "pdf";
  if (essence.startsWith("text/") || essence === "application/json") return "text";
  return null;
}

/** Text previews show at most this much; the full file is still downloadable. */
export const TEXT_PREVIEW_BYTES = 200 * 1024;
