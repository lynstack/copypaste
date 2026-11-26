// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ClipFile } from "#/shared/api";
import { verbatim } from "#/shared/i18n";
import { FilePanel } from "./file-panel";
import { fileSlots, heldFiles } from "../../model/files/file-expiry";
import type { Upload } from "../../model/files/use-uploads";

const file: ClipFile = {
  id: "f1",
  name: "notes.txt",
  mime: "text/plain",
  size: 5,
  createdAt: "2026-01-01T00:00:00Z",
  expiresAt: "2099-01-01T00:00:00.000Z",
};
const upload: Upload = { id: "u1", name: "big.zip", size: 100, loaded: 10, state: "uploading" };

function panel(props: {
  files?: ClipFile[];
  expiredFiles?: ReadonlySet<string>;
  clipExpiresAt?: string | null;
  uploads?: Upload[];
  onRetryUpload?: () => void;
}) {
  const { files = [], expiredFiles = new Set<string>(), uploads = [] } = props;
  return (
    <FilePanel
      slug="my-clip"
      files={files}
      expiredFiles={expiredFiles}
      slots={fileSlots(heldFiles(files, expiredFiles), uploads.length)}
      clipExpiresAt={props.clipExpiresAt ?? null}
      uploads={uploads}
      cryptoKey={null}
      canEdit
      onPick={vi.fn()}
      onRetryUpload={props.onRetryUpload ?? vi.fn()}
      onCancelUpload={vi.fn()}
      onDelete={vi.fn()}
    />
  );
}

describe("FilePanel focus", () => {
  it("keeps focus in the panel when a removed file takes its row away", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ files: [file] }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    rerender(panel({ files: [] }));

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /files/i }));
  });

  it("keeps focus in the panel when a canceled upload's row goes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ uploads: [upload] }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    rerender(panel({ uploads: [] }));

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /files/i }));
  });

  it("doesn't take focus when a file goes after the user moved on", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ files: [file] }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(document.body); // clicked away; focus left the panel for the page
    rerender(panel({ files: [] })); // removed on another device

    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus alone when it is elsewhere", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <>
        <button type="button">Elsewhere</button>
        {panel({ uploads: [upload] })}
      </>,
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));
    rerender(
      <>
        <button type="button">Elsewhere</button>
        {panel({ uploads: [] })}
      </>,
    );

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Elsewhere" }));
  });
});

describe("FilePanel failed uploads", () => {
  const failed: Upload = { ...upload, state: "failed", error: verbatim("Network error") };

  it("says why an upload failed and offers to retry it", async () => {
    const user = userEvent.setup();
    const onRetryUpload = vi.fn();
    const { rerender } = render(panel({ uploads: [failed], onRetryUpload }));
    expect(screen.getByRole("alert").textContent).toBe("Upload failed: Network error");

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetryUpload).toHaveBeenCalledOnce();
    rerender(panel({ uploads: [{ ...upload, loaded: 0 }], onRetryUpload }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  });

  it("offers no retry while uploading", () => {
    render(panel({ uploads: [upload] }));
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});
