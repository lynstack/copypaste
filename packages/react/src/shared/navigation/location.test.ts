// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { pushLocation, replaceLocation, subscribeToLocation } from "./location";

describe("the page's location", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
  });

  it("tells a listener of each move within the page, by the page or by the browser", () => {
    const onChange = vi.fn();
    stop = subscribeToLocation(onChange);
    const start = window.history.length;

    pushLocation("/clip#a");
    expect(window.location.pathname + window.location.hash).toBe("/clip#a");
    expect(window.history.length).toBe(start + 1);
    expect(onChange).toHaveBeenCalledTimes(1);

    replaceLocation("/clip#b");
    expect(window.location.hash).toBe("#b");
    expect(window.history.length).toBe(start + 1);
    expect(onChange).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(onChange).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it("tells a listener nothing once stopped", () => {
    const onChange = vi.fn();
    subscribeToLocation(onChange)();
    pushLocation("/clip#a");
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(onChange).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("#a");
  });
});
