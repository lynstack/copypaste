import { describe, expect, it, vi } from "vitest";

describe("the client config", () => {
  it("is refused before the host gives one", async () => {
    vi.resetModules();
    const { clientConfig } = await import("./client-config");
    expect(() => clientConfig()).toThrow("No client config");
  });

  it("puts the API under the path the app is mounted under", async () => {
    const { apiPath, setClientConfig } = await import("./client-config");
    setClientConfig({ basePath: "/paste" });
    expect(apiPath("/api/version")).toBe("/paste/api/version");
    setClientConfig({ basePath: "" });
    expect(apiPath("/api/version")).toBe("/api/version");
  });

  it.each([
    ["", "/", "/"],
    ["", "/clip", "/clip"],
    ["/paste", "/", "/paste"],
    ["/paste", "/clip", "/paste/clip"],
  ])("puts the pages under %j: %s at %s", async (basePath, path, page) => {
    const { pagePath, setClientConfig } = await import("./client-config");
    setClientConfig({ basePath });
    expect(pagePath(path)).toBe(page);
  });

  it.each([
    ["", "/"],
    ["/paste", "/paste"],
  ])("roots the app mounted under %j at %s", async (basePath, root) => {
    const { siteRoot } = await import("./client-config");
    expect(siteRoot(basePath)).toBe(root);
  });
});
