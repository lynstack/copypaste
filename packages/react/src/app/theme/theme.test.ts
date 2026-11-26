// @vitest-environment jsdom
import { designTokens, sameColor } from "@copypaste/ui/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  chooseTheme,
  currentThemeChoice,
  subscribeTheme,
  THEME_COLORS,
  THEME_SCRIPT,
  THEME_STORAGE_KEY,
} from "./theme";

let systemDark = false;
const systemListeners = new Set<() => void>();

/** A system theme the test can flip, as `matchMedia` reports it. */
function stubSystem(dark: boolean) {
  systemDark = dark;
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === "(prefers-color-scheme: dark)" && systemDark;
    },
    addEventListener: (_: string, listener: () => void) => systemListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => systemListeners.delete(listener),
  }));
}

function flipSystem(dark: boolean) {
  systemDark = dark;
  for (const listener of systemListeners) listener();
}

const isDark = () => document.documentElement.classList.contains("dark");
const chromeColors = () =>
  [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute("content"));
const runScript = () => new Function(THEME_SCRIPT)();

beforeEach(() => {
  stubSystem(false);
  document.head.innerHTML = '<meta name="description" content="x">';
});

afterEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
  systemListeners.clear();
  chooseTheme("system");
});

describe("THEME_COLORS", () => {
  it("are the background token of each theme", () => {
    const tokens = designTokens();
    expect(sameColor(THEME_COLORS.light, tokens.light.background ?? "")).toBe(true);
    expect(sameColor(THEME_COLORS.dark, tokens.dark.background ?? "")).toBe(true);
  });
});

describe("theme script", () => {
  it("shows a stored dark theme on a light system, and colors the browser chrome to match", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    runScript();
    expect(isDark()).toBe(true);
    expect(chromeColors()).toEqual([THEME_COLORS.dark]);
  });

  it("keeps the choice under the app's prefix", () => {
    expect(THEME_STORAGE_KEY).toBe("copypaste:theme");
  });

  it("shows a stored light theme on a dark system", () => {
    stubSystem(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    runScript();
    expect(isDark()).toBe(false);
    expect(chromeColors()).toEqual([THEME_COLORS.light]);
  });

  it("follows the system without a choice, or when storage is blocked", () => {
    stubSystem(true);
    runScript();
    expect(isDark()).toBe(true);

    document.documentElement.className = "";
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    runScript();
    expect(isDark()).toBe(true);
  });
});

describe("chooseTheme", () => {
  it("keeps a light or dark choice and applies it; system forgets it", () => {
    chooseTheme("dark");
    expect([localStorage.getItem(THEME_STORAGE_KEY), currentThemeChoice(), isDark()]).toEqual([
      "dark",
      "dark",
      true,
    ]);
    chooseTheme("system");
    expect([localStorage.getItem(THEME_STORAGE_KEY), currentThemeChoice(), isDark()]).toEqual([
      null,
      "system",
      false,
    ]);
  });

  it("keeps one meta of its own however often it applies", () => {
    chooseTheme("dark");
    chooseTheme("light");
    expect(chromeColors()).toEqual([THEME_COLORS.light]);
  });

  it("still applies a choice the browser won't store, even while it can read", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    chooseTheme("dark");
    expect([currentThemeChoice(), isDark()]).toEqual(["dark", true]);
    vi.restoreAllMocks();
    chooseTheme("light");
    expect([localStorage.getItem(THEME_STORAGE_KEY), currentThemeChoice()]).toEqual([
      "light",
      "light",
    ]);
  });

  it("takes a choice another tab stored over one this tab couldn't store", () => {
    const stop = subscribeTheme(applyTheme);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    chooseTheme("dark");
    vi.restoreAllMocks();
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY }));
    expect([currentThemeChoice(), isDark()]).toEqual(["light", false]);
    stop();
  });

  it("still applies the choice to this page when storage is blocked", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    chooseTheme("dark");
    expect(currentThemeChoice()).toBe("dark");
    expect(isDark()).toBe(true);
  });

  it("reads anything unknown in storage as the system's theme", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    expect(currentThemeChoice()).toBe("system");
  });
});

describe("subscribeTheme", () => {
  it("hears a choice made here, in another tab, and a change of the system theme", () => {
    const heard = vi.fn();
    const stop = subscribeTheme(heard);
    chooseTheme("light");
    window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: "something-else" }));
    flipSystem(true);
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
    chooseTheme("dark");
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("lets the page follow a system that turns dark while no choice is kept", () => {
    const stop = subscribeTheme(applyTheme);
    flipSystem(true);
    expect(isDark()).toBe(true);
    stop();
  });
});
