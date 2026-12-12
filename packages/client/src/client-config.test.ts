import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_NAME, siteNameOf } from "./client-config.ts";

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
