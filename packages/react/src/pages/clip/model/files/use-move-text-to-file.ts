"use client";

import { useRef, useState } from "react";
import { textFile } from "#/shared/lib";
import type { ClipSession } from "../session/clip-session";

/**
 * Moves the editor's text into an attached file, for text too large to save as a clip's text:
 * the editor keeps the text until the file is uploaded (`uploaded`), and keeps it, edits and all,
 * when the upload fails (`failed`).
 */
export function useMoveTextToFile(session: ClipSession) {
  const { state } = session;
  /** Text being moved into each file, cleared from the editor once that file is uploaded. */
  const moves = useRef(new Map<File, string>());
  const [moving, setMoving] = useState(false);

  /** Queues the text as a file through `attach`, which resolves whether it queued it. */
  async function moveTextToFile(attach: (files: File[]) => Promise<boolean>) {
    const text = state.doc.text;
    const file = textFile(text);
    moves.current.set(file, text);
    setMoving(true);
    if (await attach([file])) return;
    moves.current.delete(file);
    setMoving(false);
  }

  /**
   * `file` uploaded: clears the editor of the text moved into it, unless edited since, and says
   * which happened. Nothing for a file that moved no text.
   */
  function uploaded(file: File) {
    const text = moves.current.get(file);
    if (text === undefined) return;
    moves.current.delete(file);
    setMoving(false);
    if (state.doc.text !== text) {
      state.notify((m) => m.clip.notice.attachedKeptEdits(file.name), "info");
      return;
    }
    session.edit("");
    state.notify((m) => m.clipCommon.movedToFile(file.name), "info");
  }

  /**
   * `file`'s upload failed: the text stays in the editor, and a retry that uploads the file still
   * moves it, unless the upload was `canceled`.
   */
  function failed(file: File, canceled: boolean) {
    if (moves.current.has(file)) setMoving(false);
    if (canceled) moves.current.delete(file);
  }

  return { moving, moveTextToFile, uploaded, failed };
}
