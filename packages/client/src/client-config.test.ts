import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_NAME, defaultLocaleOf, siteNameOf } from "./client-config.ts";

describe("a site's name", () => {
  it.each([
    [{ basePath: "" }, "CopyPaste"],
    [{ basePath: "", siteName: "Acme Paste" }, "Acme Paste"],
  ])("is the one the site sets, else the app's own (%j)", (config, name) => {
    expect(siteNameOf(config)).toBe(name);
  });

  it("is CopyPaste for a site that sets none", () => {
    expect(DEFAULT_SITE_NAME).toBe("CopyPaste");
  });
});

describe("a site's language", () => {
  it.each([
    [{ basePath: "" }, "en"],
    [{ basePath: "", defaultLocale: "vi" as const }, "vi"],
  ])("is the one the site sets, else English (%j)", (config, locale) => {
    expect(defaultLocaleOf(config)).toBe(locale);
  });
});
