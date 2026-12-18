/** The kinds of file a row tells apart by its tile's color and the words after the file's size. */
export const FILE_KINDS = [
  "image",
  "video",
  "audio",
  "document",
  "archive",
  "text",
  "other",
] as const;

export type FileKindName = (typeof FILE_KINDS)[number];

/** A file's kind, and the extension its name ends in, in capitals ("" for none). */
export type FileKind = { kind: FileKindName; ext: string };

const DOCUMENTS = new Set([
  "pdf",
  "doc",
  "docx",
  "odt",
  "rtf",
  "xls",
  "xlsx",
  "ods",
  "ppt",
  "pptx",
  "odp",
]);
const ARCHIVES = new Set(["zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz"]);
const TEXTS = new Set(["txt", "md", "csv", "json", "xml", "yaml", "yml", "log"]);

/** The extension `name` ends in, lowercase: at most four letters or digits, else "". */
function extensionOf(name: string): string {
  const match = /\.([a-z0-9]{1,4})$/i.exec(name);
  return match?.[1]?.toLowerCase() ?? "";
}

/**
 * A file's kind, by its MIME type's family where that says it (an image, a video, a sound, text),
 * else by the extension its name ends in. Encrypted files carry a generic type, so their name,
 * once opened, decides.
 */
export function fileKind(name: string, mime: string): FileKind {
  const ext = extensionOf(name);
  const family = mime.toLowerCase().split("/")[0] ?? "";
  return { kind: kindOf(family, ext), ext: ext.toUpperCase() };
}

/** The MIME families that name a kind themselves. */
const FAMILIES: Readonly<Record<string, FileKindName>> = {
  image: "image",
  video: "video",
  audio: "audio",
};

function kindOf(family: string, ext: string): FileKindName {
  const named = FAMILIES[family];
  if (named) return named;
  if (DOCUMENTS.has(ext)) return "document";
  if (ARCHIVES.has(ext)) return "archive";
  if (family === "text" || TEXTS.has(ext)) return "text";
  return "other";
}
