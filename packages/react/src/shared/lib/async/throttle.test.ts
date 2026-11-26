import { beforeEach, describe, expect, it, vi } from "vitest";
import { throttle } from "./throttle";

beforeEach(() => vi.useFakeTimers());

describe("throttle", () => {
  it("runs once per delay, timed from the first call of the round", () => {
    const task = vi.fn();
    const t = throttle(task);
    t.schedule(100);
    vi.advanceTimersByTime(60);
    t.schedule(100); // within the round: no new timer
    vi.advanceTimersByTime(40);
    expect(task).toHaveBeenCalledOnce();
    t.schedule(100);
    vi.advanceTimersByTime(100);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("drops a scheduled run when canceled", () => {
    const task = vi.fn();
    const t = throttle(task);
    t.schedule(100);
    t.cancel();
    vi.advanceTimersByTime(200);
    expect(task).not.toHaveBeenCalled();
  });
});
