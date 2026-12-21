// @vitest-environment jsdom
/// <reference lib="dom" />
import { describe, expect, it, vi } from "vitest";

// In this order: the second test is the one after a frame was left on a faked clock.
describe("a frame asked for on a faked clock", { shuffle: false }, () => {
  it("is left waiting by its test", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ran = vi.fn();
    requestAnimationFrame(ran);
    expect(ran).not.toHaveBeenCalled();
  });

  it("keeps no frame from the test after it", async () => {
    expect(vi.isFakeTimers()).toBe(false);
    const frame = new Promise((ran) => requestAnimationFrame(ran));
    const none = new Promise((late) => setTimeout(() => late("no frame"), 500));
    expect(await Promise.race([frame, none])).not.toBe("no frame");
  });
});
