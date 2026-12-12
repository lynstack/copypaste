// @vitest-environment jsdom
import { NAME_CASE } from "@copypaste/vitest-config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserLocale, homePathIn, LOCALE_COOKIE, LOCALE_PARAM, pickLocale } from "./locale";

afterEach(() => {
  document.cookie = "lang=; max-age=0";
  window.history.replaceState(null, "", "/");
});

const browser = (acceptLanguage: string | null) => pickLocale({ acceptLanguage }, "en");

describe("pickLocale", () => {
  it("serves the language the reader picked over the browser's", () => {
    expect(pickLocale({ cookie: "en", acceptLanguage: "vi-VN,vi;q=0.9" }, "en")).toBe("en");
    expect(pickLocale({ cookie: "vi", acceptLanguage: "en-US" }, "en")).toBe("vi");
  });

  it("serves the language a link names over the one picked, as the rewrites do", () => {
    expect(pickLocale({ query: "vi", cookie: "en", acceptLanguage: "en" }, "en")).toBe("vi");
    expect(pickLocale({ query: "fr", cookie: "vi", acceptLanguage: "en" }, "en")).toBe("vi");
  });

  it("ignores a picked value it doesn't speak", () => {
    expect(pickLocale({ cookie: "fr", acceptLanguage: "vi" }, "en")).toBe("vi");
  });

  it("takes the browser's first language when the site speaks it, as the rewrites do", () => {
    expect(browser("vi-VN,vi;q=0.9,en;q=0.8")).toBe("vi");
    expect(browser("VI")).toBe("vi");
    expect(browser("en-US,vi;q=0.9")).toBe("en");
    expect(browser("fr-FR,vi;q=0.8")).toBe("en");
  });

  it("falls back to the site's language, English unless it sets another", () => {
    expect(pickLocale({ acceptLanguage: "fr" }, "vi")).toBe("vi");
    expect(pickLocale({ acceptLanguage: "en-US" }, "vi")).toBe("en");
    expect(pickLocale({}, "en")).toBe("en");
    expect(browser(null)).toBe("en");
    expect(browser("fr, de;q=0.5")).toBe("en");
    expect(browser(";;, q=x")).toBe("en");
    expect(browser("")).toBe("en");
  });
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

it("spells the language cookie and query parameter in snake_case", () => {
  expect(LOCALE_COOKIE).toMatch(NAME_CASE.snake);
  expect(LOCALE_PARAM).toMatch(NAME_CASE.snake);
});

describe("homePathIn", () => {
  it.each([
    ["/", "en", "en", "/"],
    ["/", "vi", "en", "/?lang=vi"],
    ["/paste", "en", "en", "/paste"],
    ["/paste", "vi", "en", "/paste?lang=vi"],
    ["/", "vi", "vi", "/"],
    ["/", "en", "vi", "/?lang=en"],
    ["/paste", "en", "vi", "/paste?lang=en"],
  ] as const)(
    "gives the home page %s in %s its own address on a site in %s, %s",
    (home, locale, defaultLocale, path) => {
      expect(homePathIn(home, locale, defaultLocale)).toBe(path);
    },
  );
});
