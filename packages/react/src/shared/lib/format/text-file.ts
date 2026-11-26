import { fileStamp } from "./file-stamp";
import { detectTextFormat } from "./text-format";

/** `text` as a dated file to attach, typed by its content, e.g. "text-2026-03-04T05-06-07.json". */
export function textFile(text: string): File {
  const { ext, mime } = detectTextFormat(text);
  return new File([text], `text-${fileStamp()}.${ext}`, { type: mime });
}
