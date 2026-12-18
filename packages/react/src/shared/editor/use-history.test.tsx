// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { EditorText, TextSource } from "./markdown-editor";
import { useHistory } from "./use-history";

/** A shared text whose undo tracks every edit made to it here. */
function textOf(value: string): EditorText {
  const text = new Y.Doc().getText();
  text.insert(0, value);
  // No edits merged into one by the time between them.
  return { text, undoManager: new Y.UndoManager(text, { captureTimeout: 0 }) };
}

/** A source of `first`, and `replace`, which puts another text in its place. */
function sourceOf(first: EditorText) {
  let current = first;
  const listeners = new Set<() => void>();
  const source: TextSource = {
    get: () => current,
    subscribe: (onReplaced) => {
      listeners.add(onReplaced);
      return () => listeners.delete(onReplaced);
    },
  };
  const replace = (next: EditorText) => {
    current = next;
    listeners.forEach((listener) => listener());
  };
  return { source, replace, listeners };
}

const NEITHER = { canUndo: false, canRedo: false };

describe("useHistory", () => {
  it("follows what there is to undo and to redo as the text is edited", () => {
    const shared = textOf("a");
    const { result } = renderHook(() => useHistory(sourceOf(shared).source));
    expect(result.current).toEqual(NEITHER);
    act(() => shared.text.insert(1, "b"));
    expect(result.current).toEqual({ canUndo: true, canRedo: false });
    act(() => void shared.undoManager.undo());
    expect(result.current).toEqual({ canUndo: false, canRedo: true });
    act(() => void shared.undoManager.redo());
    expect(result.current).toEqual({ canUndo: true, canRedo: false });
    act(() => shared.undoManager.clear());
    expect(result.current).toEqual(NEITHER);
  });

  it("follows the text put in another's place, and the one replaced no more", () => {
    const first = textOf("a");
    const second = textOf("b");
    const { source, replace } = sourceOf(first);
    act(() => first.text.insert(1, "x"));
    const { result } = renderHook(() => useHistory(source));
    expect(result.current).toEqual({ canUndo: true, canRedo: false });
    act(() => replace(second));
    expect(result.current).toEqual(NEITHER);
    act(() => second.text.insert(1, "y"));
    expect(result.current).toEqual({ canUndo: true, canRedo: false });
    act(() => void second.undoManager.undo());
    expect(result.current).toEqual({ canUndo: false, canRedo: true });
  });

  it("stops listening once unmounted, to the source and to the history", () => {
    const shared = textOf("a");
    const { source, listeners } = sourceOf(shared);
    const listening = () =>
      ["stack-item-added", "stack-item-popped", "stack-cleared"].map(
        (event) => shared.undoManager._observers.get(event)?.size ?? 0,
      );
    const before = listening();
    const { unmount } = renderHook(() => useHistory(source));
    expect(listening()).toEqual(before.map((count) => count + 1));
    expect(listeners.size).toBe(1);
    unmount();
    expect(listening()).toEqual(before);
    expect(listeners.size).toBe(0);
  });

  it("offers neither on the server", () => {
    const shared = textOf("a");
    shared.text.insert(1, "b");
    const { source } = sourceOf(shared);
    const Shown = () => JSON.stringify(useHistory(source));
    expect(renderToString(<Shown />)).toBe(JSON.stringify(NEITHER).replaceAll('"', "&quot;"));
  });
});
