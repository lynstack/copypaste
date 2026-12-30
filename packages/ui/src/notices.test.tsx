// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { announcedLines } from "./live-announcer.ts";
import { type Notice, Notices } from "./notices.tsx";

const LABELS = { label: "Notices", closeLabel: "Dismiss", clearLabel: "Dismiss all" };

const FAILED: Notice = { id: 1, tone: "error", text: "Upload failed" };
const COPIED: Notice = { id: 2, tone: "info", text: "Copied" };

/** An app that holds what is still to show, as `onShown` asks. */
function App({ onShown }: { onShown: (id: number) => void }) {
  const [waiting, setWaiting] = useState<readonly Notice[]>([FAILED]);
  return (
    <>
      <button type="button" onClick={() => setWaiting((held) => [...held, COPIED])}>
        Copy
      </button>
      <Notices
        {...LABELS}
        notices={waiting}
        onShown={(id) => {
          onShown(id);
          setWaiting((held) => held.filter((notice) => notice.id !== id));
        }}
      />
    </>
  );
}

const toasts = async () => within(await screen.findByRole("region", { name: "Notices" }));

describe("Notices", () => {
  it("hands each notice over once, read by its tone, and shown until it is closed", async () => {
    const user = userEvent.setup();
    const onShown = vi.fn();
    render(<App onShown={onShown} />);
    await (await toasts()).findByText("Upload failed");
    expect(onShown.mock.calls).toEqual([[1]]);
    expect(announcedLines("assertive")).toHaveLength(1);
    expect(announcedLines("assertive")[0]).toContain("Upload failed");

    await user.click(screen.getByRole("button", { name: "Copy" }));
    await (await toasts()).findByText("Copied");
    // The app holds the first no more, and it still shows.
    (await toasts()).getByText("Upload failed");
    expect(onShown.mock.calls).toEqual([[1], [2]]);
    expect(announcedLines("assertive")).toHaveLength(1);
    expect(announcedLines("polite")).toHaveLength(1);
  });

  it("stands clear of the page's bottom bar only while the page has one", async () => {
    const page = (raised: boolean) => (
      <Notices {...LABELS} notices={[FAILED]} onShown={() => {}} raised={raised} />
    );
    const { rerender } = render(page(true));
    const region = await screen.findByRole("region", { name: "Notices" });
    expect(region.className).toContain("max-lg:mb-");
    rerender(page(false));
    expect(region.className).not.toContain("max-lg:mb-");
  });
});
