import { vi } from "vitest";

/** A light system theme that never changes, as `matchMedia` reports it; jsdom has none. */
export function stubLightSystemTheme(): void {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
