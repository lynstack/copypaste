import { describe, expect, it } from "vitest";
import { reportedPath, reportedUrl } from "./reported-url";

describe("reportedPath", () => {
  it("reports every other path under the clip page's, a name typed as one included, and keeps the home page", () => {
    expect(reportedPath("/my-secret-clip")).toBe("/clip");
    expect(reportedPath("/")).toBe("/");
  });

  it("does the same below the path the app is mounted under", () => {
    expect(reportedPath("/paste/my-secret-clip", "/paste")).toBe("/paste/clip");
    expect(reportedPath("/paste", "/paste")).toBe("/paste");
  });
});

describe("reportedUrl", () => {
  it("removes the clip name, query and hash from the URL", () => {
    expect(reportedUrl("https://copypaste.example/my-secret-clip?x=1#key")).toBe(
      "https://copypaste.example/clip",
    );
  });

  it.each([
    ["https://copypaste.example/clip#my-secret-clip", ""],
    ["https://copypaste.example/clip?lang=vi#my-secret-clip.k1abc", ""],
    ["https://copypaste.example/paste/clip#my-secret-clip", "/paste"],
  ])("reports the clip link %s as its page alone", (url, basePath) => {
    expect(reportedUrl(url, basePath)).toBe(`https://copypaste.example${basePath}/clip`);
  });

  it("keeps the home page as it is", () => {
    expect(reportedUrl("https://copypaste.example/")).toBe("https://copypaste.example/");
    expect(reportedUrl("https://copypaste.example/paste?lang=vi", "/paste")).toBe(
      "https://copypaste.example/paste",
    );
  });
});
