// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Activity } from "react";
import { describe, expect, it, vi } from "vitest";
import { NOTICE_LAYER, OVERLAY_LAYER } from "./layers.ts";
import { ANNOUNCED_FOR_MS, announcedLines, LIVE_ANNOUNCER_ATTRIBUTE } from "./live-announcer.ts";
import { type Notice, NOTICE_SHOWN_MS, Notices } from "./notices.tsx";

describe("Notices", () => {
  it("shows over the page and its overlays, or in the flow of a modal holding them", () => {
    const notices = (inside: HTMLElement | null) => (
      <Notices
        notices={[{ id: 1, tone: "info", text: "Copied" }]}
        onDismiss={vi.fn()}
        dismissLabel="Dismiss"
        inside={inside}
      />
    );
    const { container, rerender } = render(notices(null));
    // The stack holds a column of errors and one of the rest, each `gap-2`.
    const stackOf = () =>
      screen.getByText("Copied", { selector: "p" }).closest(".gap-2")?.parentElement ?? null;
    expect(container.contains(stackOf())).toBe(true);
    expect(stackOf()?.classList.contains(NOTICE_LAYER)).toBe(true);
    expect(Number(NOTICE_LAYER.slice(2))).toBeGreaterThan(Number(OVERLAY_LAYER.slice(2)));

    const modal = document.body.appendChild(document.createElement("div"));
    rerender(notices(modal));
    expect(stackOf()?.parentElement).toBe(modal);
    expect(stackOf()?.classList.contains(NOTICE_LAYER)).toBe(false);
    // Moved in and out, shown anew each time, read once.
    rerender(notices(null));
    expect(container.contains(stackOf())).toBe(true);
    expect(announcedLines("polite")).toEqual(["Copied"]);
    // None to show: nothing in the modal, whose controls its padding would sit under.
    rerender(<Notices notices={[]} onDismiss={vi.fn()} dismissLabel="Dismiss" inside={modal} />);
    expect(modal.childElementCount).toBe(0);
    modal.remove();
  });

  it("reads each notice once as it shows, through the announcer there before the first", () => {
    vi.useFakeTimers();
    const shown = (notices: Notice[]) => (
      <Notices notices={notices} onDismiss={vi.fn()} dismissLabel="Dismiss" />
    );
    const { container, rerender } = render(shown([]));
    // A child of body, so marked, which a modal dialog's ariaHidden spares; no live region of
    // its own on the page, which the dialog would hide.
    const announcer = document.querySelector(`[${LIVE_ANNOUNCER_ATTRIBUTE}]`);
    expect(announcer?.parentElement).toBe(document.body);
    const [assertive, polite] = screen.getAllByRole("log");
    expect([assertive?.getAttribute("aria-live"), polite?.getAttribute("aria-live")]).toEqual([
      "assertive",
      "polite",
    ]);
    expect(container.querySelector("[aria-live], [role=alert], [role=status]")).toBeNull();

    const copied: Notice = { id: 1, tone: "info", text: "Copied" };
    rerender(shown([copied]));
    const failed: Notice = { id: 2, tone: "error", text: "Upload failed" };
    rerender(shown([copied, failed]));
    rerender(shown([copied, failed]));
    expect(polite?.textContent).toBe("Copied");
    expect(assertive?.textContent).toBe("Upload failed");
    act(() => vi.advanceTimersByTime(ANNOUNCED_FOR_MS - 1));
    expect(assertive?.textContent).toBe("Upload failed");
    act(() => vi.advanceTimersByTime(1));
    // Read by then: taken out, the toast itself still shown until dismissed.
    expect(assertive?.textContent).toBe("");
    expect(within(container).getByText("Upload failed")).toBeInstanceOf(HTMLParagraphElement);
    vi.useRealTimers();
  });

  it("reads a notice no more when its page is hidden and shown again, as Activity does", () => {
    const page = (mode: "hidden" | "visible") => (
      <Activity mode={mode}>
        <Notices
          notices={[{ id: 1, tone: "info", text: "Copied" }]}
          onDismiss={vi.fn()}
          dismissLabel="Dismiss"
        />
      </Activity>
    );
    const { rerender } = render(page("visible"));
    rerender(page("hidden"));
    rerender(page("visible"));
    expect(screen.getAllByRole("log").map((region) => region.textContent)).toEqual(["", "Copied"]);
  });

  it("keeps errors until dismissed and lets info messages fade", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(
      <Notices
        notices={[
          { id: 1, tone: "error", text: "Upload failed" },
          { id: 2, tone: "info", text: "Encryption was turned off" },
        ]}
        onDismiss={onDismiss}
        dismissLabel="Dismiss"
      />,
    );
    act(() => vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledExactlyOnceWith(2);
    act(() => vi.advanceTimersByTime(NOTICE_SHOWN_MS));
    expect(onDismiss).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("dismisses a notice when its button is pressed", () => {
    const onDismiss = vi.fn();
    render(
      <Notices
        notices={[{ id: 7, tone: "error", text: "Upload failed" }]}
        onDismiss={onDismiss}
        dismissLabel="Dismiss"
      />,
    );
    act(() => screen.getByRole("button", { name: "Dismiss" }).click());
    expect(onDismiss).toHaveBeenCalledExactlyOnceWith(7);
  });

  it.each([
    ["the pointer rests on it", "pointerEnter", "pointerLeave"],
    ["focus is in it", "focus", "blur"],
  ] as const)(
    "holds an info notice while %s, then shows it its full time again",
    (_c, hold, end) => {
      vi.useFakeTimers();
      const onDismiss = vi.fn();
      render(
        <Notices
          notices={[{ id: 3, tone: "info", text: "Copied" }]}
          onDismiss={onDismiss}
          dismissLabel="Dismiss"
        />,
      );
      const button = screen.getByRole("button", { name: "Dismiss" });
      act(() => vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1));
      fireEvent[hold](button);
      act(() => vi.advanceTimersByTime(NOTICE_SHOWN_MS * 2));
      expect(onDismiss).not.toHaveBeenCalled();
      fireEvent[end](button);
      act(() => vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1));
      expect(onDismiss).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(onDismiss).toHaveBeenCalledExactlyOnceWith(3);
      vi.useRealTimers();
    },
  );
});
