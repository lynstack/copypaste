"use client";

import { PaperclipIcon } from "@lynstack/gom-react/icons/paperclip";
import { type Ref, useRef } from "react";
import { useMessages } from "#/shared/i18n";
import { Button } from "#/shared/ui";

/**
 * Opens the browser's file picker and hands the files picked to `onPick`: the attached files'
 * heading's button.
 */
export function AttachButton({
  ref,
  disabled,
  onPick,
}: {
  ref?: Ref<HTMLButtonElement>;
  /** The clip holds as many files as the site allows. */
  disabled: boolean;
  onPick: (files: File[]) => void;
}) {
  const t = useMessages().clip.files;
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        ref={ref}
        variant="secondary"
        size="xs"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <PaperclipIcon className="size-3.5" />
        {t.attach}
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) onPick(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
    </>
  );
}
