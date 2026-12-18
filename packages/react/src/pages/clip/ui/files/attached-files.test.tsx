// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ClipFile } from "#/shared/api";
import { verbatim } from "#/shared/i18n";
import { AttachedFiles } from "./attached-files";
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
  onAttach?: (files: File[]) => void;
  canEdit?: boolean;
  dropping?: boolean;
}) {
  const { files = [], expiredFiles = new Set<string>(), uploads = [] } = props;
  return (
    <AttachedFiles
      slug="my-clip"
      files={files}
      expiredFiles={expiredFiles}
      slots={fileSlots(heldFiles(files, expiredFiles), uploads.length)}
      clipExpiresAt={props.clipExpiresAt ?? null}
      uploads={uploads}
      clipKey={null}
      canEdit={props.canEdit ?? true}
      onRetryUpload={props.onRetryUpload ?? vi.fn()}
      onCancelUpload={vi.fn()}
      onDelete={vi.fn()}
      onAttach={props.onAttach}
      dropping={props.dropping ?? false}
    />
  );
}

describe("AttachedFiles focus", () => {
  it("keeps focus in the panel when a removed file takes its row away", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ files: [file, newer] }));
    await user.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    rerender(panel({ files: [file] }));

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Attached/ }));
  });

  it("keeps focus in the panel when a canceled upload's row goes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(panel({ files: [file], uploads: [upload] }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    rerender(panel({ files: [file], uploads: [] }));

    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Attached/ }));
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

describe("AttachedFiles", () => {
  it("lists the newest file first", () => {
    render(panel({ files: [file, newer] }));
    const names = screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(names[0]).toContain("later.txt");
    expect(names[1]).toContain("notes.txt");
  });

  it("says how to attach while it holds none, and that a drop lands here while files drag", () => {
    const { rerender } = render(panel({}));
    expect(screen.getByRole("heading").textContent).toBe("Attached · 0");
    screen.getByText("Drop or paste files to attach them.");
    rerender(panel({ dropping: true }));
    screen.getByText("Drop files to attach");
    expect(screen.queryByText("Drop or paste files to attach them.")).toBeNull();
  });

  it("titles a clip's files by their count where they can't change, with no note", () => {
    render(panel({ files: [file], canEdit: false }));
    expect(screen.getByRole("heading").textContent).toBe("Files · 1");
    expect(screen.queryByText("Drop or paste files to attach them.")).toBeNull();
  });

  it("attaches the files picked from its heading's button, which it has only when it may", async () => {
    const onAttach = vi.fn();
    const { rerender } = render(panel({ onAttach }));
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("No file input");
    const picked = new File(["a"], "a.txt");
    await userEvent.upload(input, [picked]);
    expect(onAttach).toHaveBeenCalledWith([picked]);
    rerender(panel({}));
    expect(screen.queryByRole("button", { name: "Attach files" })).toBeNull();
  });

  it("shows five files, then all of them once asked, and fewer again", async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      ...file,
      id: `f${i}`,
      name: `file-${i}.txt`,
      createdAt: `2026-01-0${i + 1}T00:00:00Z`,
    }));
    const { rerender } = render(panel({ files: many.slice(0, 5) }));
    // Five fit: nothing to show more of.
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
    rerender(panel({ files: many }));
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    await userEvent.click(screen.getByRole("button", { name: "Show all 7" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });
});

describe("AttachedFiles failed uploads", () => {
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
