"use client";

import { type Ref, useRef } from "react";
import { useMessages } from "#/shared/i18n";
import { Button, PaperclipIcon } from "#/shared/ui";

/**
 * Opens the browser's file picker and hands the files picked to `onPick`. Its label shows from
 * `sm`; on phones the icon stands alone, the label still read.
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
        variant="ghost"
        size="xs"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <PaperclipIcon />
        <span className="max-sm:sr-only">{t.attach}</span>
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
