import { afterEach, describe, expect, it, vi } from "vitest";
import { answerNewClip, requestNewClip } from "./new-clip-request";

let stopAnswering: (() => void) | null = null;
afterEach(() => stopAnswering?.());

describe("a request for a new clip", () => {
  it("is answered at once by the home page that shows, never leaving it", () => {
    const focus = vi.fn();
    const goHome = vi.fn();
    stopAnswering = answerNewClip(focus);
    requestNewClip(goHome);
    expect(focus).toHaveBeenCalledOnce();
    expect(goHome).not.toHaveBeenCalled();
  });

  it("goes home when no home page shows, which answers it once as it shows, not again", () => {
    const goHome = vi.fn();
    requestNewClip(goHome);
    expect(goHome).toHaveBeenCalledOnce();
    const focus = vi.fn();
    stopAnswering = answerNewClip(focus);
    expect(focus).toHaveBeenCalledOnce();
    stopAnswering();
    const later = vi.fn();
    stopAnswering = answerNewClip(later);
    expect(later).not.toHaveBeenCalled();
  });

  it("goes home once the home page hides, its answer withdrawn", () => {
    const focus = vi.fn();
    answerNewClip(focus)();
    const goHome = vi.fn();
    requestNewClip(goHome);
    expect(goHome).toHaveBeenCalledOnce();
    expect(focus).not.toHaveBeenCalled();
    stopAnswering = answerNewClip(vi.fn()); // takes the pending request, for the next test
  });

  it("is still answered by the home page showing when the one it replaced hides after it", () => {
    const hideReplaced = answerNewClip(vi.fn());
    const focus = vi.fn();
    stopAnswering = answerNewClip(focus);
    hideReplaced();
    const goHome = vi.fn();
    requestNewClip(goHome);
    expect(focus).toHaveBeenCalledOnce();
    expect(goHome).not.toHaveBeenCalled();
  });
});
