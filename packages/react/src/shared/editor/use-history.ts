"use client";

import { useSyncExternalStore } from "react";
import type { TextSource } from "./markdown-editor";

/** What an undo history tells when what it can undo or redo may have changed. */
const HISTORY_EVENTS = ["stack-item-added", "stack-item-popped", "stack-cleared"] as const;

const CAN_UNDO = 1;
const CAN_REDO = 2;

/**
 * Whether the text of `source` has an edit of this editor's to undo, and one undone to redo,
 * followed as it is edited and as the text is replaced. Neither on the server.
 */
export function useHistory(source: TextSource): { canUndo: boolean; canRedo: boolean } {
  const subscribe = (onChange: () => void) => {
    let history = source.get().undoManager;
    const listen = (how: "on" | "off") =>
      HISTORY_EVENTS.forEach((event) => history[how](event, onChange));
    listen("on");
    const stop = source.subscribe(() => {
      listen("off");
      history = source.get().undoManager;
      listen("on");
      onChange();
    });
    return () => {
      stop();
      listen("off");
    };
  };
  // One number, so a snapshot is the same value while nothing changed.
  const can = useSyncExternalStore(
    subscribe,
    () => {
      const { undoStack, redoStack } = source.get().undoManager;
      return (undoStack.length > 0 ? CAN_UNDO : 0) + (redoStack.length > 0 ? CAN_REDO : 0);
    },
    () => 0,
  );
  return { canUndo: (can & CAN_UNDO) > 0, canRedo: (can & CAN_REDO) > 0 };
}
