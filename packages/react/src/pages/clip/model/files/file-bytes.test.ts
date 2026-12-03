import { fileItemData } from "@copypaste/crypto/clip-keys";
import { describe, expect, it, vi } from "vitest";
import { api, OPAQUE_MIME, type ClipFile } from "#/shared/api";
import { encryptBytes, fileCipherKey } from "#/shared/crypto";
import { ShownError } from "#/shared/i18n";
import { clipFileUrlOf, loadFileBytes, previewOf } from "./file-bytes";
import { TEXT_PREVIEW_BYTES } from "../../lib/preview";

const FILE: ClipFile = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "notes.txt",
  mime: "text/plain",
  size: 5,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-01-08T00:00:00.000Z",
  wrappedKey: null,
};
const bytesOf = (text: string) => new TextEncoder().encode(text);
const textOf = (bytes: ArrayBuffer) => new TextDecoder().decode(bytes);

describe("loadFileBytes", () => {
  it("downloads by the reveal's link when the file came with one", async () => {
    const fetched = vi.fn(async (_url: string) => new Response("hello"));
    vi.stubGlobal("fetch", fetched);
    const signs = vi.spyOn(api, "fileUrl");
    const bytes = await loadFileBytes(
      clipFileUrlOf("my-clip"),
      { ...FILE, url: "https://store.test/a" },
      null,
    );
    expect(textOf(bytes)).toBe("hello");
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(["https://store.test/a"]);
    expect(signs).not.toHaveBeenCalled();
  });

  it("asks the API for a link otherwise, and opens the bytes under the file's own key", async () => {
    const key = await fileCipherKey(new Uint8Array(32).fill(7));
    const sealed = await encryptBytes(key, bytesOf("secret"), fileItemData("fileBytes"));
    vi.stubGlobal("fetch", async () => new Response(sealed));
    const signs = vi.spyOn(api, "fileUrl").mockResolvedValue({ url: "https://store.test/signed" });
    const bytes = await loadFileBytes(
      clipFileUrlOf("my-clip"),
      { ...FILE, mime: OPAQUE_MIME },
      key,
    );
    expect(textOf(bytes)).toBe("secret");
    expect(signs).toHaveBeenCalledExactlyOnceWith("my-clip", FILE.id);
  });

  it("says the download failed when storage refuses it", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 403 }));
    const loading = loadFileBytes(
      clipFileUrlOf("my-clip"),
      { ...FILE, url: "https://store.test/a" },
      null,
    );
    await expect(loading).rejects.toBeInstanceOf(ShownError);
    await expect(loading).rejects.toMatchObject({
      message: new ShownError((m) => m.clip.files.downloadFailed).message,
    });
  });
});

describe("previewOf", () => {
  it("shows a text's head, saying when it cut the rest", () => {
    const long = bytesOf("a".repeat(TEXT_PREVIEW_BYTES + 1)).buffer;
    expect(previewOf(bytesOf("hi").buffer, "text", "text/plain")).toEqual({
      kind: "text",
      text: "hi",
      truncated: false,
    });
    const full = bytesOf("a".repeat(TEXT_PREVIEW_BYTES)).buffer;
    expect(previewOf(full, "text", "text/plain")).toMatchObject({ truncated: false });
    expect(previewOf(long, "text", "text/plain")).toEqual({
      kind: "text",
      text: "a".repeat(TEXT_PREVIEW_BYTES),
      truncated: true,
    });
  });

  it.each([
    ["an image", "image", "image/png", "image/png"],
    ["a PDF", "pdf", "application/pdf; charset=x", "application/pdf"],
  ] as const)("shows %s from a blob of exactly its type", (_case, kind, mime, type) => {
    const made: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      if (blob instanceof Blob) made.push(blob);
      return "blob:preview";
    });
    expect(previewOf(bytesOf("x").buffer, kind, mime)).toEqual({ kind, url: "blob:preview" });
    expect(made.map((blob) => blob.type)).toEqual([type]);
  });
});
