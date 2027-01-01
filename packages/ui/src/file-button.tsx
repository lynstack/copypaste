"use client";

import { FileUploadButton, type FileUploadButtonProps } from "@lynstack/gom-react/file-upload";

/**
 * gom's FileUploadButton at the app's size for a button in a list or a heading. `onPick` gets what
 * was picked, whatever its type or size: the app says what it refuses as it attaches or sends it.
 */
export function FileButton({
  onPick,
  ...props
}: Omit<
  FileUploadButtonProps,
  "accept" | "maxSize" | "onFilesReject" | "onFilesSelect" | "size"
> & {
  /** Gets the files picked, at least one. */
  onPick: (files: File[]) => void;
}) {
  return (
    <FileUploadButton
      {...props}
      size="xs"
      onFilesSelect={(files) => onPick([...files])}
      onFilesReject={() => {}}
    />
  );
}
