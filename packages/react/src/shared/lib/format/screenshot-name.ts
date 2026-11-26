import { fileStamp } from "./file-stamp";

/** Gives pasted screenshots (which browsers all name "image.png") a unique, dated name. */
export function nameScreenshot(file: File): File {
  if (file.name && file.name !== "image.png") return file;
  const ext = file.type.split("/")[1] || "png";
  return new File([file], `screenshot-${fileStamp()}.${ext}`, { type: file.type });
}
