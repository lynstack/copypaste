"use client";

import { cva } from "@lynstack/class-recipe";
import { FileIcon } from "@lynstack/gom-react/icons/file";
import type { ReactNode } from "react";
import type { FileKind } from "#/shared/lib";

/** A file's tile: its extension, in its kind's color. */
export const fileTile = cva({
  base: "relative flex size-9 shrink-0 items-center justify-center rounded-lg text-[10px] font-semibold tracking-wide [&>svg]:size-4",
  variants: {
    kind: {
      image: "bg-success text-success-foreground",
      video: "bg-primary/10 text-primary",
      audio: "bg-primary/10 text-primary",
      document: "bg-destructive/10 text-destructive",
      archive: "bg-warning text-warning-foreground",
      text: "bg-muted text-muted-foreground",
      other: "bg-muted text-muted-foreground",
    },
  },
});

/** The mark on a tile's corner: where a file goes, or how it ended. */
export const tileBadge = cva({
  base: "absolute -right-1.5 -bottom-1.5 flex size-4.5 items-center justify-center rounded-full border-2 border-card [&>svg]:size-2.5",
  variants: {
    tone: {
      going: "bg-primary text-primary-foreground",
      done: "bg-success-foreground text-card",
      ended: "bg-destructive text-card",
    },
  },
});

/**
 * The tile at a file's row's start: its extension in its kind's color, or a file's icon where its
 * name has none, with `badge` on its corner.
 */
export function FileTile({
  file,
  badge,
}: {
  file: FileKind;
  badge?: { tone: "going" | "done" | "ended"; icon: ReactNode };
}) {
  return (
    <span aria-hidden className={fileTile({ kind: file.kind })}>
      {file.ext || <FileIcon />}
      {badge && <span className={tileBadge({ tone: badge.tone })}>{badge.icon}</span>}
    </span>
  );
}
