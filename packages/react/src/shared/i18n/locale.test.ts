// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserLocale, LOCALE_PARAM } from "./locale";

afterEach(() => {
  document.cookie = "lang=; max-age=0";
  window.history.replaceState(null, "", "/");
});

describe("browserLocale", () => {
  it("makes the server's choice from the URL, the cookie and the browser's languages", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["vi-VN", "en"]);
    expect(browserLocale("en")).toBe("vi");
    document.cookie = "lang=en";
    expect(browserLocale("en")).toBe("en");
    window.history.replaceState(null, "", `/?${LOCALE_PARAM}=vi`);
    expect(browserLocale("en")).toBe("vi");
  });

  it("falls back to the site's language", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["fr-FR"]);
    expect(browserLocale("vi")).toBe("vi");
    expect(browserLocale("en")).toBe("en");
  });

  it("reads the browser's first language alone, apart from the next", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en", "vi"]);
    expect(browserLocale("vi")).toBe("en");
  });
});
