// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { appStorageKey } from "./app-storage-key";
import { storedChoice } from "./stored-choice";

const KEY = appStorageKey("test-choice");
const SIZES = ["small", "medium", "large"] as const;
const sizeChoice = () => storedChoice(KEY, SIZES, "medium");

/** A change of `key` in another tab, as this one hears of it. */
const changedElsewhere = (key: string | null) =>
  window.dispatchEvent(new StorageEvent("storage", { key }));

afterEach(() => localStorage.clear());

describe("storedChoice", () => {
  it("is the fallback until one is chosen, and for a stored value that is no choice", () => {
    expect(sizeChoice().current()).toBe("medium");
    localStorage.setItem(KEY, "huge");
    expect(sizeChoice().current()).toBe("medium");
  });

  it("keeps a choice for every page of this browser, the fallback as no entry", () => {
    sizeChoice().choose("large");
    expect(localStorage.getItem(KEY)).toBe("large");
    expect(sizeChoice().current()).toBe("large");
    sizeChoice().choose("medium");
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(sizeChoice().current()).toBe("medium");
  });

  it("tells its subscribers of a choice, until they stop", () => {
    const choice = sizeChoice();
    const told = vi.fn();
    const stop = choice.subscribe(told);
    choice.choose("small");
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    choice.choose("large");
    expect(told).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["its key changed", KEY, 1],
    ["storage cleared", null, 1],
    ["another key changed", appStorageKey("other"), 0],
  ])("tells its subscribers when another tab has %s", (_case, key, times) => {
    const choice = sizeChoice();
    const told = vi.fn();
    const stop = choice.subscribe(told);
    changedElsewhere(key);
    expect(told).toHaveBeenCalledTimes(times);
    stop();
    changedElsewhere(KEY);
    expect(told).toHaveBeenCalledTimes(times);
  });

  it("keeps a choice storage refuses for this page, until another tab stores one", () => {
    const choice = sizeChoice();
    const stop = choice.subscribe(() => {});
    const refusing = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    choice.choose("large");
    expect(choice.current()).toBe("large");
    expect(localStorage.getItem(KEY)).toBeNull();
    refusing.mockRestore();
    // A change of another key leaves it; the other tab's stored choice replaces it.
    changedElsewhere(appStorageKey("other"));
    expect(choice.current()).toBe("large");
    localStorage.setItem(KEY, "small");
    changedElsewhere(KEY);
    expect(choice.current()).toBe("small");
    stop();
  });

  it("stores a choice again once storage takes it", () => {
    const choice = sizeChoice();
    const refusing = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    choice.choose("large");
    refusing.mockRestore();
    choice.choose("small");
    localStorage.setItem(KEY, "large");
    expect(choice.current()).toBe("large");
  });

  it("is the fallback where storage can't be read", () => {
    localStorage.setItem(KEY, "large");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(sizeChoice().current()).toBe("medium");
  });
});
