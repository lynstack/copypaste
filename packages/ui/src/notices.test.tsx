// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NOTICE_SHOWN_MS, Notices } from "./notices.tsx";

describe("Notices", () => {
  it("keeps its live regions mounted before any notice, so the first one is announced", () => {
    const { rerender } = render(
      <Notices notices={[]} onDismiss={vi.fn()} dismissLabel="Dismiss" />,
    );
    const status = screen.getByRole("status");
    const alert = screen.getByRole("alert");
    rerender(
      <Notices
        notices={[{ id: 1, tone: "info", text: "Copied" }]}
        onDismiss={vi.fn()}
        dismissLabel="Dismiss"
      />,
    );
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toContain("Copied");
    expect(screen.getByRole("alert")).toBe(alert);
    // A new notice is read alone, not with every one already on screen.
    expect(status.getAttribute("aria-atomic")).toBe("false");
    expect(alert.getAttribute("aria-atomic")).toBe("false");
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
    expect(screen.getByRole("alert").textContent).toContain("Upload failed");
    expect(screen.getByRole("status").textContent).toContain("Encryption was turned off");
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
