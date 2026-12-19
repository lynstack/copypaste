import { describe, expect, it } from "vitest";
import { reportedFrameUrl, reportedPath, reportedUrl } from "./reported-url.ts";

const SITE = "https://copypaste.example";
const SECRET = "my-secret-clip";

describe("reportedPath", () => {
  it.each([
    ["/", ""],
    ["/clip", ""],
    ["/paste", "/paste"],
    ["/paste/", "/paste"],
    ["/paste/clip", "/paste"],
  ])("keeps the app's page %s below %j as it is", (path, basePath) => {
    expect(reportedPath(path, basePath)).toBe(path);
  });

  it.each([
    [`/${SECRET}`, "", "/not-found"],
    [`/clip/${SECRET}`, "", "/not-found"],
    [`/api/${SECRET}`, "", "/not-found"],
    [`/_next/${SECRET}`, "", "/not-found"],
    [`/paste/${SECRET}`, "/paste", "/paste/not-found"],
    [`/${SECRET}`, "/paste", "/paste/not-found"],
  ])("reports %s, which may be a typed clip name, as not found", (path, basePath, reported) => {
    expect(reportedPath(path, basePath)).toBe(reported);
  });
});

describe("reportedUrl", () => {
  it.each([
    [`${SITE}/clip#${SECRET}`, "", `${SITE}/clip`],
    [`${SITE}/clip?x=1#${SECRET}.k1abc`, "", `${SITE}/clip`],
    [`${SITE}/paste/clip#${SECRET}`, "/paste", `${SITE}/paste/clip`],
  ])("reports the clip address %s as its page alone", (url, basePath, reported) => {
    expect(reportedUrl(url, basePath)).toBe(reported);
  });

  it("keeps a page's language and campaign parameters, and no other", () => {
    expect(reportedUrl(`${SITE}/?lang=vi&utm_source=news&ref=me#x`)).toBe(
      `${SITE}/?lang=vi&utm_source=news`,
    );
    expect(reportedUrl(`${SITE}/paste/clip?utm_medium=mail#${SECRET}`, "/paste")).toBe(
      `${SITE}/paste/clip?utm_medium=mail`,
    );
  });

  it("drops a lang naming no language the app speaks", () => {
    expect(reportedUrl(`${SITE}/clip?lang=${SECRET}`)).toBe(`${SITE}/clip`);
  });

  it("reports a path the app has no page at as not found, with no query at all", () => {
    expect(reportedUrl(`${SITE}/${SECRET}?lang=vi&utm_source=${SECRET}#k`)).toBe(
      `${SITE}/not-found`,
    );
  });
});

describe("reportedFrameUrl", () => {
  it.each([
    [`${SITE}/_next/static/chunks/app.js?dpl=abc`, "", `${SITE}/_next/static/chunks/app.js`],
    [
      `${SITE}/paste/_next/static/chunks/app.js`,
      "/paste",
      `${SITE}/paste/_next/static/chunks/app.js`,
    ],
  ])("keeps the build file %s below %j, without its query", (url, basePath, reported) => {
    expect(reportedFrameUrl(url, basePath)).toBe(reported);
  });

  it.each([
    [`${SITE}/clip?x=1#${SECRET}`, "", `${SITE}/clip`],
    [`${SITE}/paste/${SECRET}`, "/paste", `${SITE}/paste/not-found`],
    [`${SITE}/_next/${SECRET}`, "", `${SITE}/not-found`],
  ])("reports any other URL %s as the page's", (url, basePath, reported) => {
    expect(reportedFrameUrl(url, basePath)).toBe(reported);
  });
});
