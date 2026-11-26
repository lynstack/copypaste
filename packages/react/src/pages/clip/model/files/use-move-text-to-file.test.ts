// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useMoveTextToFile } from "./use-move-text-to-file";
import { ClipSession } from "../session/clip-session";

/** A session holding `text`, its text being moved into a file that was queued. */
async function moving(text: string) {
  vi.useFakeTimers();
  const session = new ClipSession("my-clip", () => {});
  session.edit(text);
  const { result } = renderHook(() => useMoveTextToFile(session));
  let queued: File | undefined;
  await act(() =>
    result.current.moveTextToFile(async ([file]) => {
      queued = file;
      return true;
    }),
  );
  return { session, move: result, file: defined(queued) };
}

describe("useMoveTextToFile", () => {
  it.each([
    ["failed, then uploaded by a retry, clears the editor", false, ""],
    ["canceled, then uploaded anyway, leaves the editor's text", true, "words to move"],
  ])("a move whose upload %s", async (_case, canceled, left) => {
    const { session, move, file } = await moving("words to move");
    act(() => move.current.failed(file, canceled));
    expect(move.current.moving).toBe(false);
    act(() => move.current.uploaded(file));
    expect(session.state.doc.text).toBe(left);
  });
});
