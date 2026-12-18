// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ClipEntity from "#/entities/clip";
import type { FileMeta, SealKey } from "#/entities/clip";
import { OPAQUE_MIME, type ClipFile } from "#/shared/api";
import type * as FileBytes from "../../model/files/file-bytes";

/** Names being opened, each answered by the test, in the order asked. */
const opening: { key: CryptoKey; answer: (meta: FileMeta | null) => void }[] = [];
/** The id of a clip key the file's own key isn't wrapped under. */
const ANOTHER_KEY_ID = "keyid2keyid2key2";
/** The file's own key under each clip key, as the clip's key opens it. */
const fileKeys = new WeakMap<SealKey, CryptoKey>();
const fileKeyUnder = (clipKey: SealKey) => {
  const key = fileKeys.get(clipKey) ?? ({} as CryptoKey);
  fileKeys.set(clipKey, key);
  return key;
};
vi.mock("#/entities/clip", async (importOriginal) => {
  const actual = await importOriginal<typeof ClipEntity>();
  return {
    ...actual,
    clipKeys: {
      ...actual.clipKeys,
      // Like AES-GCM, a file key wrapped under another clip key doesn't open.
      fileKeyOf: async (clipKey: SealKey) => {
        if (clipKey.keyId === ANOTHER_KEY_ID)
          throw new DOMException("Unreadable", "OperationError");
        return fileKeyUnder(clipKey);
      },
    },
    openFileMeta: (key: CryptoKey) =>
      new Promise<FileMeta | null>((answer) => void opening.push({ key, answer })),
  };
});

/** The keys each file was opened under, to download or preview it, in order. */
const downloadedUnder: (CryptoKey | null)[] = [];
vi.mock("../../model/files/file-bytes", async (importOriginal) => {
  const actual = await importOriginal<typeof FileBytes>();
  return {
    ...actual,
    openFile: (urlOf: FileBytes.FileUrlOf, file: ClipFile, key: CryptoKey | null) => {
      downloadedUnder.push(key);
      // Opened as unencrypted: the keys here are stand-ins no cipher takes.
      return actual.openFile(urlOf, file, null);
    },
  };
});

const { FileRow } = await import("./file-row");
const { clipFileUrlOf } = await import("../../model/files/file-bytes");

const FILE: ClipFile = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "notes.txt",
  mime: "text/plain",
  size: 5,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-01-08T00:00:00.000Z",
  wrappedKey: null,
  url: "https://store.test/notes.txt",
};

/** An encrypted file as the server holds it: its name sealed, its type the generic one. */
const SEALED_FILE: ClipFile = { ...FILE, name: "c2VhbGVk", mime: OPAQUE_MIME };

/** A clip's key, as the row takes it. */
const aClipKey = (): SealKey => ({ key: {} as CryptoKey, keyId: "keyidkeyidkeyid0" });

const row = (
  clipKey: SealKey | null,
  file = clipKey ? SEALED_FILE : FILE,
  { expired = false, showsExpiry = false } = {},
) => (
  <ul>
    <FileRow
      fileUrlOf={clipFileUrlOf("my-clip")}
      file={file}
      expired={expired}
      showsExpiry={showsExpiry}
      clipKey={clipKey}
      canEdit
      onDelete={async () => {}}
    />
  </ul>
);

afterEach(() => {
  opening.length = 0;
  downloadedUnder.length = 0;
});

describe("FileRow", () => {
  it("says whether its preview is open, and which part of the page shows it", async () => {
    vi.stubGlobal("fetch", async () => new Response("hello"));
    const user = userEvent.setup();
    render(row(null));
    const toggle = screen.getByRole("button", { name: "Preview" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    await user.click(toggle);
    const hide = await screen.findByRole("button", { name: "Hide" });
    expect(hide.getAttribute("aria-expanded")).toBe("true");
    const region = document.getElementById(hide.getAttribute("aria-controls") ?? "");
    expect(region?.textContent).toContain("hello");

    await user.click(hide);
    expect(screen.getByRole("button", { name: "Preview" }).getAttribute("aria-expanded")).toBe(
      "false",
    );
  });

  it("keeps focus on Preview while its file loads, which a second press doesn't load again", async () => {
    let respond!: (response: Response) => void;
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (respond = resolve)));
    const user = userEvent.setup();
    render(row(null));
    const toggle = screen.getByRole("button", { name: "Preview" });
    await user.click(toggle);
    await user.click(toggle);
    expect(downloadedUnder).toHaveLength(1);
    expect(document.activeElement).toBe(toggle);

    await act(async () => respond(new Response("hello")));
    expect(await screen.findByRole("button", { name: "Hide" })).toBe(toggle);
    expect(document.activeElement).toBe(toggle);
  });

  it("shows the name opened under the key it has now, not one opened under a key before", async () => {
    const before = aClipKey();
    const now = aClipKey();
    const { rerender } = render(row(before));
    rerender(row(now));
    await act(async () => {});
    const [first, second] = opening;
    // Each name opened under the file's own key, as the clip's key of the moment opens it.
    expect(first?.key).toBe(fileKeyUnder(before));
    expect(second?.key).toBe(fileKeyUnder(now));

    await act(async () => second?.answer({ name: "current.txt", mime: "text/plain" }));
    await act(async () => first?.answer({ name: "stale.txt", mime: "text/plain" }));
    screen.getByText("current.txt");
    expect(screen.queryByText("stale.txt")).toBeNull();
  });

  it("waits on a name being opened, then says when the key can't open it", async () => {
    render(row(aClipKey()));
    screen.getByText("Decrypting…");
    const download = () => screen.getByRole("button", { name: "Download" }) as HTMLButtonElement;
    expect(download().disabled).toBe(true);

    await act(async () => {});
    await act(async () => opening[0]?.answer(null));
    screen.getByText("(undecryptable file)");
    // The server holds a generic type, and no name says the kind: a file's.
    screen.getByText(/ · File$/);
    expect(download().disabled).toBe(false);
  });

  it("says when the clip's key doesn't open the file's own key, opening no name", async () => {
    render(row({ key: {} as CryptoKey, keyId: ANOTHER_KEY_ID }));
    await screen.findByText("(undecryptable file)");
    expect(opening).toEqual([]);
  });

  it("downloads a file's bytes under its own key, and a plain clip's under none", async () => {
    vi.stubGlobal("fetch", async () => new Response("hello"));
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:file");
    const clipKey = aClipKey();
    const user = userEvent.setup();
    const { unmount } = render(row(clipKey));
    await act(async () => {});
    await act(async () => opening[0]?.answer({ name: "notes.txt", mime: "text/plain" }));
    await user.click(screen.getByRole("button", { name: "Download" }));
    unmount();
    render(row(null));
    await user.click(screen.getByRole("button", { name: "Download" }));
    expect(downloadedUnder).toEqual([fileKeyUnder(clipKey), null]);
    expect(downloadedUnder[0]).toBe(fileKeyUnder(clipKey));
  });

  it("downloads a file whose name can't be opened, under a name that gives none of it", async () => {
    vi.stubGlobal("fetch", async () => new Response("hello"));
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:file");
    const savedAs: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click(
      this: HTMLAnchorElement,
    ) {
      savedAs.push(this.download);
    });
    const user = userEvent.setup();
    render(row(aClipKey()));
    await act(async () => {});
    await act(async () => opening[0]?.answer(null));
    await user.click(screen.getByRole("button", { name: "Download" }));
    await vi.waitFor(() => expect(savedAs).toEqual(["download"]));
  });

  it("shows how much of a download was read, until the file is saved", async () => {
    let storage!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => void (storage = controller),
    });
    vi.stubGlobal("fetch", async () => new Response(body));
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:file");
    const saved = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    render(row(null, { ...FILE, size: 4 }));
    await user.click(screen.getByRole("button", { name: "Download" }));
    await screen.findByText("0%");

    await act(async () => storage.enqueue(Uint8Array.of(1)));
    await screen.findByText("25%");
    await act(async () => storage.enqueue(Uint8Array.of(2, 3)));
    await screen.findByText("75%");
    expect(saved).not.toHaveBeenCalled();
    // Pressed again, it starts no second download, and keeps focus.
    const download = screen.getByRole("button", { name: "Download" });
    await user.click(download);
    expect(downloadedUnder).toHaveLength(1);
    expect(document.activeElement).toBe(download);

    await act(async () => {
      storage.enqueue(Uint8Array.of(4));
      storage.close();
    });
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(screen.queryByText(/%$/)).toBeNull());
    expect(download.getAttribute("aria-disabled")).toBeNull();
  });

  it("says a download failed, showing no progress, when the file can't be read to its end", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new DOMException("Unreadable", "OperationError"));
      },
    });
    vi.stubGlobal("fetch", async () => new Response(body));
    const saved = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    render(row(null));
    await user.click(screen.getByRole("button", { name: "Download" }));
    await vi.waitFor(() => expect(announcedLines("assertive")).toHaveLength(1));
    expect(screen.queryByText(/%$/)).toBeNull();
    expect(saved).not.toHaveBeenCalled();
  });

  it("says why a download failed beside the file, read wherever focus is", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
    const user = userEvent.setup();
    render(row(null));
    await user.click(screen.getByRole("button", { name: "Download" }));
    const [said] = announcedLines("assertive");
    expect(said).toMatch(/\S/);
    // The same words the row shows, which a modal sheet over the page doesn't keep unheard.
    expect(screen.getByText(said ?? "", { selector: "p" })).toBeInstanceOf(HTMLParagraphElement);
    expect(announcedLines("assertive")).toHaveLength(1);
  });

  it("names a file whose opened name is empty by what it is", async () => {
    render(row(aClipKey()));
    await act(async () => {});
    await act(async () => opening[0]?.answer({ name: "", mime: "text/plain" }));
    screen.getByText("download");
  });
});
