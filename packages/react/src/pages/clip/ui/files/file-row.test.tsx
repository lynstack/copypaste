// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ClipEntity from "#/entities/clip";
import type { FileMeta } from "#/entities/clip";
import { OPAQUE_MIME, type ClipFile } from "#/shared/api";

/** Names being opened, each answered by the test, in the order asked. */
const opening: { key: CryptoKey; answer: (meta: FileMeta | null) => void }[] = [];
vi.mock("#/entities/clip", async (importOriginal) => ({
  ...(await importOriginal<typeof ClipEntity>()),
  openFileMeta: (key: CryptoKey) =>
    new Promise<FileMeta | null>((answer) => void opening.push({ key, answer })),
}));

const { FileRow } = await import("./file-row");

const FILE: ClipFile = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "notes.txt",
  mime: "text/plain",
  size: 5,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-01-08T00:00:00.000Z",
  url: "https://store.test/notes.txt",
};

/** An encrypted file as the server holds it: its name sealed, its type the generic one. */
const SEALED_FILE: ClipFile = { ...FILE, name: "c2VhbGVk", mime: OPAQUE_MIME };

const row = (
  cryptoKey: CryptoKey | null,
  file = cryptoKey ? SEALED_FILE : FILE,
  { expired = false, showsExpiry = false } = {},
) => (
  <ul>
    <FileRow
      slug="my-clip"
      file={file}
      expired={expired}
      showsExpiry={showsExpiry}
      cryptoKey={cryptoKey}
      canEdit
      onDelete={() => {}}
    />
  </ul>
);

afterEach(() => {
  opening.length = 0;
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

  it("shows the name opened under the key it has now, not one opened under a key before", async () => {
    const before = {} as CryptoKey;
    const now = {} as CryptoKey;
    const { rerender } = render(row(before));
    rerender(row(now));
    const [first, second] = opening;
    expect([first?.key, second?.key]).toEqual([before, now]);

    await act(async () => second?.answer({ name: "current.txt", mime: "text/plain" }));
    await act(async () => first?.answer({ name: "stale.txt", mime: "text/plain" }));
    screen.getByText("current.txt");
    expect(screen.queryByText("stale.txt")).toBeNull();
  });

  it("waits on a name being opened, then says when the key can't open it", async () => {
    render(row({} as CryptoKey));
    screen.getByText("Decrypting…");
    const download = () => screen.getByRole("button", { name: "Download" }) as HTMLButtonElement;
    expect(download().disabled).toBe(true);

    await act(async () => opening[0]?.answer(null));
    screen.getByText("(undecryptable file)");
    screen.getByText(new RegExp(OPAQUE_MIME)); // the type the server holds
    expect(download().disabled).toBe(false);
  });

  it("names a file whose opened name is empty by what it is", async () => {
    render(row({} as CryptoKey));
    await act(async () => opening[0]?.answer({ name: "", mime: "text/plain" }));
    screen.getByText("download");
  });
});
