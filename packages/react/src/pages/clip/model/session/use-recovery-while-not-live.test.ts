// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChannelStatus, NotLiveStatus } from "#/shared/realtime";
import { statusWhileRecovering, useRecoveryWhileNotLive } from "./use-recovery-while-not-live";
import { hidePage, restoreVisibility, showPage } from "../../test/page-visibility";

afterEach(restoreVisibility);

describe("statusWhileRecovering", () => {
  it.each<[ChannelStatus, ChannelStatus, ChannelStatus]>([
    // While down, a retry that only began changes nothing shown.
    ["offline", "connecting", "offline"],
    ["full", "connecting", "full"],
    ["addressFull", "connecting", "addressFull"],
    ["addressSpent", "connecting", "addressSpent"],
    ["siteSpent", "connecting", "siteSpent"],
    ["live", "connecting", "connecting"],
    // Its outcome does.
    ["offline", "live", "live"],
    ["full", "live", "live"],
    ["siteSpent", "live", "live"],
    ["addressFull", "addressSpent", "addressSpent"],
    ["addressSpent", "offline", "offline"],
    // Full stays what is told while a retry finds nothing better to say.
    ["full", "offline", "full"],
    ["full", "unavailable", "full"],
    ["full", "addressSpent", "addressSpent"],
  ])("shows %s, then told %s, as %s", (current, next, shown) => {
    expect(statusWhileRecovering(current, next)).toBe(shown);
  });
});

describe("useRecoveryWhileNotLive", () => {
  const RETRY_MS = 1_000;

  /** The hook on a page whose live sync is `status`, at a time past any look at the tab. */
  function recovering(status: NotLiveStatus | null) {
    vi.useFakeTimers({ now: 1_000_000 });
    const events = { catchUp: vi.fn(), rejoin: vi.fn(), retryDelay: () => RETRY_MS };
    const hook = renderHook(
      ({ now }: { now: NotLiveStatus | null }) => useRecoveryWhileNotLive(now, 0, events),
      { initialProps: { now: status } },
    );
    return { ...events, ...hook };
  }
  const focus = () => window.dispatchEvent(new Event("focus"));

  it("tries again after its delay only while the tab is shown, counted anew once it is", () => {
    const { rejoin } = recovering("full");
    hidePage();
    vi.advanceTimersByTime(10 * RETRY_MS);
    expect(rejoin).not.toHaveBeenCalled();
    showPage();
    vi.advanceTimersByTime(RETRY_MS - 1);
    expect(rejoin).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(rejoin).toHaveBeenCalledOnce();
  });

  it("catches up and joins again once for a look that fires focus and visibility together", () => {
    const { catchUp, rejoin } = recovering("offline");
    showPage();
    focus();
    expect(catchUp).toHaveBeenCalledOnce();
    expect(rejoin).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(RETRY_MS);
    rejoin.mockClear();
    focus();
    expect(catchUp).toHaveBeenCalledTimes(2);
    expect(rejoin).toHaveBeenCalledOnce();
  });

  it("does nothing on a focus of a tab still hidden", () => {
    const { catchUp } = recovering("offline");
    hidePage();
    focus();
    expect(catchUp).not.toHaveBeenCalled();
  });

  it("stops once live sync runs", () => {
    const { catchUp, rejoin, rerender } = recovering("siteSpent");
    rerender({ now: null });
    vi.advanceTimersByTime(10 * RETRY_MS);
    hidePage();
    showPage();
    focus();
    vi.advanceTimersByTime(10 * RETRY_MS);
    expect(catchUp).not.toHaveBeenCalled();
    expect(rejoin).not.toHaveBeenCalled();
  });
});
