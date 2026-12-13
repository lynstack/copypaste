// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useWakeLock } from "./use-wake-lock";

/** A browser's wake lock, which records each request and release. */
function wakeLock() {
  const log: string[] = [];
  const request = vi.fn(async () => {
    log.push("request");
    return { release: async () => void log.push("release") } as WakeLockSentinel;
  });
  vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
  return log;
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("useWakeLock", () => {
  it("keeps the screen on while active, asking again as the page shows, and lets it go after", async () => {
    const log = wakeLock();
    const { rerender } = renderHook(({ on }) => useWakeLock(on), { initialProps: { on: false } });
    await settled();
    expect(log).toEqual([]);
    rerender({ on: true });
    await settled();
    expect(log).toEqual(["request"]);
    document.dispatchEvent(new Event("visibilitychange"));
    await settled();
    expect(log).toEqual(["request", "request"]);
    rerender({ on: false });
    await settled();
    expect(log).toEqual(["request", "request", "release"]);
    document.dispatchEvent(new Event("visibilitychange"));
    await settled();
    expect(log).toHaveLength(3);
  });

  it("lets a lock go that comes once no longer wanted", async () => {
    const log = wakeLock();
    const { unmount } = renderHook(() => useWakeLock(true));
    unmount();
    await settled();
    expect(log).toEqual(["request", "release"]);
  });

  it("takes a refusal quietly, asking again as the page shows", async () => {
    const request = vi.fn(() => Promise.reject(new DOMException("Low battery", "NotAllowedError")));
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
    const { unmount } = renderHook(() => useWakeLock(true));
    document.dispatchEvent(new Event("visibilitychange"));
    // An unhandled rejection would fail the test run.
    await settled();
    expect(request).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("asks nothing of a hidden page, nor of a browser without wake locks", async () => {
    const log = wakeLock();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    renderHook(() => useWakeLock(true));
    await settled();
    expect(log).toEqual([]);
    vi.stubGlobal("navigator", {});
    expect(() => renderHook(() => useWakeLock(true))).not.toThrow();
  });
});
