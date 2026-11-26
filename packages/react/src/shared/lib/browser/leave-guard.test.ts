// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import { guardLeaving } from "./leave-guard";

/** Whether closing the tab now would ask first: a `beforeunload` a listener canceled. */
function leavingAsks(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("guardLeaving", () => {
  it("asks while any holder would lose work, and not once each is released", () => {
    let holds = false;
    const releaseHolding = guardLeaving(() => holds);
    const releaseEmpty = guardLeaving(() => false);
    expect(leavingAsks()).toBe(false);
    holds = true;
    expect(leavingAsks()).toBe(true);
    releaseHolding();
    expect(leavingAsks()).toBe(false);
    releaseEmpty();
    expect(leavingAsks()).toBe(false);
  });

  it("listens while any holder is kept, and stops once the last is released", () => {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const releaseFirst = guardLeaving(() => true);
    const releaseSecond = guardLeaving(() => false);
    expect(added).toHaveBeenCalledOnce();
    const [type, listener] = defined(added.mock.calls[0]);
    expect(type).toBe("beforeunload");
    releaseFirst();
    expect(removed).not.toHaveBeenCalled();
    releaseSecond();
    expect(removed).toHaveBeenCalledExactlyOnceWith("beforeunload", listener);
  });
});
