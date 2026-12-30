"use client";

import { PaperclipIcon } from "@lynstack/gom-react/icons/paperclip";
import { XIcon } from "@lynstack/gom-react/icons/x";
import type { RefObject } from "react";
import { formatSize, useLocale, useMessages } from "#/shared/i18n";
import { badgeVariants } from "#/shared/ui";

/** The files to upload with the new clip, each with a button to take it off. */
export function AttachmentList({
  files,
  onRemove,
  listRef,
}: {
  files: File[];
  onRemove: (index: number) => void;
  /** The list, whose buttons take focus when a neighbour is removed. */
  listRef: RefObject<HTMLUListElement | null>;
}) {
  const t = useMessages().home.create;
  const { locale } = useLocale();
  if (files.length === 0) return null;
  return (
    <ul ref={listRef} className="flex flex-wrap gap-2 px-2 pb-2" aria-label={t.attached}>
      {files.map((f, i) => (
        <li
          key={`${f.name}-${i}`}
          className={badgeVariants({ variant: "outline", className: "max-w-full" })}
        >
          <PaperclipIcon className="size-3.5" />
          <span className="truncate">{f.name}</span>
          <span className="text-muted-foreground">{formatSize(f.size, locale)}</span>
          <button
            type="button"
            // On touch screens a 44 px target; negative margins keep the chip its size.
            className="-mr-1 grid place-items-center rounded text-muted-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-50 pointer-coarse:-my-3 pointer-coarse:-mr-3 pointer-coarse:size-11"
            aria-label={t.remove(f.name)}
            onClick={() => onRemove(i)}
          >
            <XIcon className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  );
}
