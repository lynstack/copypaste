"use client";

import { useState, type DragEvent } from "react";

const carriesFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");

/**
 * Files dropped on an element go to `onFiles`, always: every drag of files is claimed, so the
 * browser never opens a dropped file and leaves the page. `dragging` (files over the element) is
 * set only while `highlight`; `onFiles` decides whether files are taken.
 */
export function useFileDrop(onFiles: (files: File[]) => void, highlight = true) {
  const [over, setOver] = useState(false);
  return {
    dragging: over && highlight,
    dropTarget: {
      onDragOver: (e: DragEvent) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      },
    },
  };
}
