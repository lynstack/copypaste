// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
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
  wrappedKey: null,
};
/** Attached after `file`. */
const newer: ClipFile = { ...file, id: "f2", name: "later.txt", createdAt: "2026-01-02T00:00:00Z" };
const upload: Upload = { id: "u1", name: "big.zip", size: 100, loaded: 10, state: "uploading" };

function panel(props: {
  files?: ClipFile[];
  expiredFiles?: ReadonlySet<string>;
  clipExpiresAt?: string | null;
  uploads?: Upload[];
  onRetryUpload?: () => void;
  direct?: { count: number; content: ReactNode };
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
      clipKey={null}
      canEdit
      onRetryUpload={props.onRetryUpload ?? vi.fn()}
      onCancelUpload={vi.fn()}
      onDelete={vi.fn()}
      direct={props.direct}
    />
  );
}

describe("FilePanel focus", () => {
  it("keeps focus in the panel when a removed file takes its row away", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ files: [file, newer] }));
    await user.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    rerender(panel({ files: [file] }));

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /files/i }));
  });

  it("keeps focus in the panel when a canceled upload's row goes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ files: [file], uploads: [upload] }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    rerender(panel({ files: [file], uploads: [] }));

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /files/i }));
  });

  it("doesn't take focus when a file goes after the user moved on", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ files: [file, newer] }));
    await user.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
    await user.click(document.body); // clicked away; focus left the panel for the page
    rerender(panel({ files: [file] })); // removed on another device

    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus alone when it is elsewhere", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <>
        <button type="button">Elsewhere</button>
        {panel({ files: [file], uploads: [upload] })}
      </>,
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));
    rerender(
      <>
        <button type="button">Elsewhere</button>
        {panel({ files: [file], uploads: [] })}
      </>,
    );

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Elsewhere" }));
  });
});

describe("FilePanel", () => {
  it("lists the newest file first", () => {
    render(panel({ files: [file, newer] }));
    const names = screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(names[0]).toContain("later.txt");
    expect(names[1]).toContain("notes.txt");
  });

  it("shows nothing while the clip holds no file and no upload", () => {
    const { container } = render(panel({}));
    expect(container.textContent).toBe("");
  });
});

describe("FilePanel failed uploads", () => {
  const failed: Upload = { ...upload, state: "failed", error: verbatim("Network error") };

  it("says why an upload failed and offers to retry it", async () => {
    const user = userEvent.setup();
    const onRetryUpload = vi.fn();
    const { rerender } = render(panel({ uploads: [upload], onRetryUpload }));
    rerender(panel({ uploads: [failed], onRetryUpload }));
    // Shown beside the file, and read wherever focus is.
    screen.getByText("Upload failed: Network error", { selector: "p" });
    expect(announcedLines("assertive")).toEqual(["Upload failed: Network error"]);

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

describe("FilePanel, beside what was sent directly", () => {
  const direct = (count: number) => ({ count, content: <p>direct transfers</p> });

  it("shows the transfers alone while nothing is attached", () => {
    render(panel({ direct: direct(1) }));
    expect(screen.getByText("direct transfers").tagName).toBe("P");
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("switches between the attached files and the transfers, showing a new transfer at once", async () => {
    const { rerender } = render(panel({ files: [file], direct: direct(1) }));
    expect(screen.queryByText("direct transfers")).toBeNull();
    expect(screen.getByText("notes.txt").textContent).toBe("notes.txt");
    await userEvent.click(screen.getByRole("radio", { name: "Sent directly · 1" }));
    expect(screen.getByText("direct transfers").tagName).toBe("P");
    expect(screen.queryByText("notes.txt")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Attached · 1" }));
    expect(screen.getByRole("radio", { name: "Attached · 1" })).toHaveProperty("checked", true);
    expect(screen.queryByText("direct transfers")).toBeNull();
    rerender(panel({ files: [file], direct: direct(2) }));
    expect(screen.getByText("direct transfers").tagName).toBe("P");
  });

  it("hides the uploads with the files while the transfers show, and switches nothing alone", async () => {
    const { rerender } = render(panel({ uploads: [upload], direct: direct(1) }));
    // The uploads' list alone: no empty list of files.
    expect(screen.getAllByRole("list")).toHaveLength(1);
    await userEvent.click(screen.getByRole("radio", { name: "Sent directly · 1" }));
    expect(screen.queryByText("big.zip")).toBeNull();
    expect(screen.queryByRole("list", { name: "Uploads" })).toBeNull();
    rerender(panel({ files: [file] }));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("list", { name: "Uploads" })).toBeNull();
  });

  it("shows nothing with neither", () => {
    const { container } = render(panel({}));
    expect(container.innerHTML).toBe("");
  });
});
