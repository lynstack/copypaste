// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { buttonVariants } from "#/shared/ui";
import { filesSummary, FilesCard } from "./files-card";
import { FilesJump, type FilesSummary } from "./files-jump";
import type { Upload } from "../../model/files/use-uploads";
import type { TransferEntry } from "../../model/transfer/tab-transfers";

const upload = (extra: Partial<Upload>): Upload => ({
  id: "u",
  name: "a.zip",
  size: 100,
  loaded: 25,
  state: "uploading",
  ...extra,
});

const transfer = (state: TransferEntry["state"]): TransferEntry => ({
  id: "t",
  role: "sending",
  peer: "them",
  peerName: null,
  file: { name: "film.mp4", size: 8, type: "" },
  state,
});

const moving = (bytes: number, total: number) =>
  transfer({ phase: "moving", bytes, total, held: false, reconnecting: false });

describe("filesSummary", () => {
  // [case, held, uploads, transfers, summary]
  it.each([
    ["nothing", 0, [], [], { attached: 0, uploading: null, moving: null, failed: 0 }],
    [
      "uploads by their bytes, a failed one counted apart",
      2,
      [upload({ loaded: 25 }), upload({ loaded: 75, size: 300 }), upload({ state: "failed" })],
      [],
      { attached: 2, uploading: 0.25, moving: null, failed: 1 },
    ],
    [
      "transfers moving bytes, one that ended counted as failed",
      0,
      [],
      [
        moving(2, 8),
        moving(6, 8),
        transfer({ phase: "waiting" }),
        transfer({ phase: "ended", reason: "lost", byPeer: false }),
      ],
      { attached: 0, uploading: null, moving: 0.5, failed: 1 },
    ],
    [
      "an upload of no bytes as not started",
      0,
      [upload({ size: 0, loaded: 0 })],
      [],
      { attached: 0, uploading: 0, moving: null, failed: 0 },
    ],
  ] as [string, number, Upload[], TransferEntry[], FilesSummary][])(
    "sums %s",
    (_, held, uploads, transfers, summary) => {
      expect(filesSummary(held, uploads, transfers)).toEqual(summary);
    },
  );
});

describe("FilesCard", () => {
  it("is nothing with neither column", () => {
    const { container } = render(<FilesCard attached={false} direct={false} />);
    expect(container.innerHTML).toBe("");
  });

  it("splits into two columns from md only with both", () => {
    const { container, rerender } = render(<FilesCard attached={<p>a</p>} direct={false} />);
    expect(container.firstElementChild?.className).not.toContain("md:grid-cols-2");
    rerender(<FilesCard attached={<p>a</p>} direct={<p>b</p>} />);
    expect(container.firstElementChild?.className).toContain("md:grid-cols-2");
  });
});

describe("FilesJump", () => {
  const summary = (extra: Partial<FilesSummary>): FilesSummary => ({
    attached: 0,
    uploading: null,
    moving: null,
    failed: 0,
    ...extra,
  });

  /** A card the jump goes to, with its heading; and the jump itself. */
  function setup(shown: FilesSummary) {
    const target = createRef<HTMLDivElement>();
    const view = render(
      <>
        <FilesJump target={target} summary={shown} />
        <div ref={target}>
          <h2 tabIndex={-1}>Attached</h2>
        </div>
      </>,
    );
    return { ...view, target };
  }

  it.each([
    [summary({}), "Go to the files: none yet"],
    [summary({ attached: 2 }), "Go to the files: 2 files attached"],
    [
      summary({ attached: 1, uploading: 0.371, moving: 0.42, failed: 1 }),
      "Go to the files: 1 failed, 1 file attached, uploading 37%, sending directly 42%",
    ],
  ])("names what the card holds: %o", (shown, name) => {
    setup(shown);
    screen.getByRole("button", { name });
  });

  it.each([
    ["quiet", summary({ attached: 1 }), "secondary"],
    ["in primary while a file goes up", summary({ uploading: 0.5 }), "active"],
    ["in primary while one is sent directly", summary({ moving: 0.5 }), "active"],
    ["in red once one failed", summary({ uploading: 0.5, failed: 1 }), "destructive-ghost"],
  ] as const)("shows %s", (_, shown, variant) => {
    setup(shown);
    const own = shown.failed > 0 ? "-my-px shrink-0 bg-destructive/10" : "-my-px shrink-0";
    expect(screen.getByRole("button").className).toBe(
      buttonVariants({ variant, size: "xs", className: own }),
    );
  });

  it("scrolls to the card and focuses its heading", async () => {
    const { target } = setup(summary({ attached: 1 }));
    const scrolled = vi.fn();
    if (target.current) target.current.scrollIntoView = scrolled;
    await userEvent.click(screen.getByRole("button"));
    expect(scrolled).toHaveBeenCalledWith({ behavior: "smooth", block: "nearest" });
    expect(document.activeElement).toBe(screen.getByRole("heading"));
  });

  it("hides while the card is on screen, and shows once it leaves", () => {
    let report: (entries: { isIntersecting: boolean }[]) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof report) {
          report = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const { unmount } = setup(summary({ attached: 1 }));
    expect(screen.queryByRole("button")).not.toBeNull();
    act(() => report([{ isIntersecting: true }]));
    expect(screen.queryByRole("button")).toBeNull();
    act(() => report([{ isIntersecting: false }]));
    expect(screen.queryByRole("button")).not.toBeNull();
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
