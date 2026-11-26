// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ShownError, verbatim } from "#/shared/i18n";
import { useUploads, type UploadOne } from "./use-uploads";

const file = (name: string) => new File(["x".repeat(10)], name);

function deferredUploads() {
  const pending = new Map<
    string,
    { resolve: () => void; reject: (e: Error) => void; progress: (n: number) => void }
  >();
  const uploadOne = vi.fn<UploadOne>(
    (f, { onProgress, signal }) =>
      new Promise<void>((resolve, reject) => {
        pending.set(f.name, { resolve, reject, progress: onProgress });
        signal.addEventListener("abort", () => reject(new DOMException("x", "AbortError")));
      }),
  );
  return { pending, uploadOne };
}

describe("useUploads", () => {
  it("runs a few at a time and reports progress", async () => {
    const { pending, uploadOne } = deferredUploads();
    const { result } = renderHook(() => useUploads({ uploadOne, concurrency: 2 }));

    act(() => result.current.enqueue([file("a"), file("b"), file("c")]));
    expect(uploadOne).toHaveBeenCalledTimes(2);
    expect(result.current.uploads.map((u) => u.state)).toEqual([
      "uploading",
      "uploading",
      "queued",
    ]);

    act(() => defined(pending.get("a")).progress(5));
    expect(defined(result.current.uploads[0]).loaded).toBe(5);

    await act(async () => defined(pending.get("a")).resolve());
    expect(uploadOne).toHaveBeenCalledTimes(3);
    expect(result.current.uploads.map((u) => u.name)).toEqual(["b", "c"]);
  });

  it("keeps failures on the list with a reason", async () => {
    const { pending, uploadOne } = deferredUploads();
    const { result } = renderHook(() => useUploads({ uploadOne }));
    act(() => result.current.enqueue([file("a")]));
    const tooLarge = verbatim("Too large");
    await act(async () => defined(pending.get("a")).reject(new ShownError(tooLarge)));
    expect(result.current.uploads[0]).toMatchObject({ state: "failed", error: tooLarge });
    expect(result.current.active).toBe(0);
  });

  it("retries a failed upload with the same file", async () => {
    const { pending, uploadOne } = deferredUploads();
    const { result } = renderHook(() => useUploads({ uploadOne }));
    const a = file("a");
    act(() => result.current.enqueue([a]));
    await act(async () => defined(pending.get("a")).reject(new Error("Offline")));
    const id = defined(result.current.uploads[0]).id;

    act(() => result.current.retry(id));
    expect(uploadOne).toHaveBeenCalledTimes(2);
    expect(uploadOne.mock.calls[1]?.[0]).toBe(a);
    expect(result.current.uploads[0]).toMatchObject({ id, state: "uploading", loaded: 0 });
    expect(result.current.uploads[0]?.error).toBeUndefined();
    expect(result.current.active).toBe(1);

    await act(async () => defined(pending.get("a")).resolve());
    expect(result.current.uploads).toEqual([]);
  });

  it("can't retry an upload that was dismissed", async () => {
    const { pending, uploadOne } = deferredUploads();
    const { result } = renderHook(() => useUploads({ uploadOne }));
    act(() => result.current.enqueue([file("a")]));
    await act(async () => defined(pending.get("a")).reject(new Error("Offline")));
    const id = defined(result.current.uploads[0]).id;
    act(() => result.current.cancel(id));
    act(() => result.current.retry(id));
    expect(uploadOne).toHaveBeenCalledTimes(1);
    expect(result.current.uploads).toEqual([]);
  });

  it("cancels a running upload, stopping its request, and removes it", async () => {
    const { uploadOne } = deferredUploads();
    const { result } = renderHook(() => useUploads({ uploadOne }));
    act(() => result.current.enqueue([file("a")]));
    const id = defined(result.current.uploads[0]).id;
    await act(async () => result.current.cancel(id));
    expect(defined(uploadOne.mock.calls[0])[1].signal.aborted).toBe(true);
    expect(result.current.uploads).toEqual([]);
  });

  it("cancels a queued upload so it never starts", async () => {
    const { pending, uploadOne } = deferredUploads();
    const { result } = renderHook(() => useUploads({ uploadOne, concurrency: 1 }));
    act(() => result.current.enqueue([file("a"), file("b")]));
    const queued = defined(result.current.uploads[1]).id;
    act(() => result.current.cancel(queued));
    await act(async () => defined(pending.get("a")).resolve());
    expect(uploadOne).toHaveBeenCalledOnce();
    expect(result.current.uploads).toEqual([]);
  });

  it("stops what is uploading and starts nothing more once unmounted", async () => {
    const { uploadOne } = deferredUploads();
    const { result, unmount } = renderHook(() => useUploads({ uploadOne, concurrency: 1 }));
    act(() => result.current.enqueue([file("a"), file("b")]));
    unmount();
    await act(async () => {});
    expect(defined(uploadOne.mock.calls[0])[1].signal.aborted).toBe(true);
    expect(uploadOne).toHaveBeenCalledOnce();
  });
});
