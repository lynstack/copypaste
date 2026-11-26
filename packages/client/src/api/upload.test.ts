import { describe, expect, it, vi } from "vitest";
import { fetchUpload } from "./upload.ts";

const body = new Blob(["hello"]);
const headers = { "content-type": "text/plain" };

describe("fetchUpload", () => {
  it("puts the bytes with the headers, and reports the whole body once storage took it", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null));
    vi.stubGlobal("fetch", fetchMock);
    const progress: number[] = [];
    await fetchUpload("https://store.test/put", body, headers, {
      onProgress: (loaded) => progress.push(loaded),
    });
    expect(fetchMock.mock.calls).toEqual([
      ["https://store.test/put", { method: "PUT", headers, body, signal: undefined }],
    ]);
    expect(progress).toEqual([5]);
  });

  it("needs no one told of its progress", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null)),
    );
    await expect(fetchUpload("https://store.test/put", body, headers, {})).resolves.toBeUndefined();
  });

  it("rejects with storage's status when storage refuses, reporting no progress", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 403 })),
    );
    const progress: number[] = [];
    const err = await fetchUpload("https://store.test/put", body, headers, {
      onProgress: (loaded) => progress.push(loaded),
    }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 403, failure: "storage" });
    expect(progress).toEqual([]);
  });

  it("rejects as offline when no answer came", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const err = await fetchUpload("https://store.test/put", body, headers, {}).catch(
      (e: unknown) => e,
    );
    expect(err).toMatchObject({ status: 0, failure: "offline" });
  });

  it("rejects with the caller's abort, sending nothing once it aborted first", async () => {
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new TypeError("aborted")));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const uploading = fetchUpload("https://store.test/put", body, headers, {
      signal: controller.signal,
    });
    controller.abort();
    await expect(uploading).rejects.toMatchObject({ name: "AbortError" });

    await expect(
      fetchUpload("https://store.test/put", body, headers, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
