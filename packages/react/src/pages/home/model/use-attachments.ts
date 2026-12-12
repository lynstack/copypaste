"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { admitFiles } from "#/entities/clip";
import { siteLimits } from "#/shared/api";
import type { Message, ShownWords } from "#/shared/i18n";
import { textFile } from "#/shared/lib";

/**
 * Files pasted or dropped on the form, to upload once the new clip is open; what went wrong
 * attaching them, and what happened to text attached as a file. When a chip goes, focus moves
 * to its neighbour in `listRef`, else to `fallbackRef`; when text moves into a file, to its new
 * chip. `onAttach` runs on every attach.
 */
export function useAttachments({
  listRef,
  fallbackRef,
  onAttach,
}: {
  listRef: RefObject<HTMLUListElement | null>;
  fallbackRef: RefObject<HTMLButtonElement | null>;
  onAttach: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<ShownWords>(null);
  /** What happened to text pasted or moved into a file. */
  const [note, setNote] = useState<ShownWords>(null);
  /**
   * Index of the attachment whose button takes the focus next: a removed one's neighbour, or the
   * file text was just moved into, whose chip replaces the focused "Move" button.
   */
  const focusChipAt = useRef<number | null>(null);

  // A removed chip, or the "Move" button, took the focused button with it. Not the text field: on
  // a phone, focusing it opens the keyboard.
  useLayoutEffect(() => {
    const at = focusChipAt.current;
    if (at === null) return;
    focusChipAt.current = null;
    const buttons = listRef.current?.querySelectorAll("button");
    const next = buttons?.[Math.min(at, buttons.length - 1)];
    (next ?? fallbackRef.current)?.focus();
  }, [files, listRef, fallbackRef]);

  /** Adds files to upload with the clip; false if none could be. */
  function attach(list: File[]): boolean {
    const { admitted, problem } = admitFiles(list, files.length, siteLimits.get());
    setFiles((prev) => [...prev, ...admitted]);
    setError(problem && { words: problem });
    onAttach();
    return admitted.length > 0;
  }

  /**
   * Attaches `list` whole, after `pastedText` as a file (with its note) when given; attaches
   * nothing when any of them won't go, and resolves why, null once all went.
   */
  function attachWhole(
    list: File[],
    pastedText: { text: string; maxTextBytes: number } | null,
  ): Message | null {
    const pasted = pastedText && textFile(pastedText.text);
    const all = pasted ? [pasted, ...list] : list;
    const { admitted, problem } = admitFiles(all, files.length, siteLimits.get());
    // A problem is said of each file left out.
    if (problem) return problem;
    setFiles((prev) => [...prev, ...admitted]);
    setError(null);
    if (pasted && pastedText) {
      setNote({ words: (m) => m.clipCommon.pastedAsFile(pasted.name, pastedText.maxTextBytes) });
    }
    onAttach();
    return null;
  }

  /** Attaches pasted text over the site's `maxTextBytes` as a file instead. */
  function attachPastedText(pasted: string, maxTextBytes: number) {
    const file = textFile(pasted);
    const words: Message = (m) => m.clipCommon.pastedAsFile(file.name, maxTextBytes);
    setNote(attach([file]) ? { words } : null);
  }

  /** Moves `text` into an attached file, its chip taking the focus; false if it couldn't. */
  function moveTextToFile(text: string): boolean {
    const file = textFile(text);
    if (!attach([file])) return false;
    focusChipAt.current = files.length;
    setNote({ words: (m) => m.clipCommon.movedToFile(file.name) });
    return true;
  }

  function remove(index: number) {
    focusChipAt.current = index;
    setFiles((prev) => prev.filter((_, j) => j !== index));
    setError(null);
    setNote(null);
  }

  function clear() {
    setFiles([]);
    setError(null);
    setNote(null);
  }

  return {
    files,
    error,
    note,
    attach,
    attachWhole,
    attachPastedText,
    moveTextToFile,
    remove,
    clear,
  };
}
