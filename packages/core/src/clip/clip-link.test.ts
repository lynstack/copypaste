import { describe, expect, it } from "vitest";
import {
  CLIP_NAME_IN_LOCATION,
  clipInLocation,
  clipLinkPath,
  type ClipLocation,
} from "./clip-link.ts";

const BASE_PATHS = ["", "/paste", "/paste/tools"];

/** A secret as `newLinkSecret` writes one: 22 base64url characters, any case. */
const SECRET = "AbC_-9xyzXYZ0123456789";

// [pathname, hash, what clipInLocation reads], each below every base path in BASE_PATHS.
const LOCATIONS: [string, string, ClipLocation][] = [
  ["/clip", "#a-b", { form: "link", name: "a-b", secret: null }],
  ["/clip", "a-b", { form: "link", name: "a-b", secret: null }],
  ["/Clip", "#A-B", { form: "link", name: "a-b", secret: null }],
  ["/clip", "#a%2Db", { form: "link", name: "a-b", secret: null }],
  ["/clip", "#api", { form: "link", name: "api", secret: null }],
  ["/clip", "#clip", { form: "link", name: "clip", secret: null }],
  ["/clip", "", { form: "invalid", reason: "malformed" }],
  ["/clip", "#", { form: "invalid", reason: "malformed" }],
  ["/clip", "#a%zz", { form: "invalid", reason: "malformed" }],
  ["/clip", "#a_b", { form: "invalid", reason: "malformed" }],
  ["/clip", `#${"x".repeat(65)}`, { form: "invalid", reason: "malformed" }],
  ["/clip", "#a-b.", { form: "invalid", reason: "malformed" }],
  ["/clip", "#a-b.k", { form: "invalid", reason: "malformed" }],
  ["/clip", "#a-b.k1a=", { form: "invalid", reason: "malformed" }],
  ["/clip", "#a-b.x9zz", { form: "invalid", reason: "unsupported" }],
  ["/clip", "#a-b.x9", { form: "invalid", reason: "unsupported" }],
  ["/clip", `#a-b.k1${SECRET}`, { form: "link", name: "a-b", secret: SECRET }],
  ["/clip", `#A-B.k1${SECRET}`, { form: "link", name: "a-b", secret: SECRET }],
  ["/clip", "#a-b.k1", { form: "invalid", reason: "incomplete" }],
  ["/clip", "#a-b.k1AbC_-9", { form: "invalid", reason: "incomplete" }],
  ["/clip", `#a-b.k1${SECRET}A`, { form: "invalid", reason: "incomplete" }],
  ["/clip", `#a-b.k2${SECRET}`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#a-b.k1${SECRET}.k1${SECRET}`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#a-b.k1${SECRET}.w1abc`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#.k1${SECRET}`, { form: "invalid", reason: "malformed" }],
  ["/clip", `#bad_name.k1${SECRET}`, { form: "invalid", reason: "malformed" }],
  ["/clip", `#a-b.k1${SECRET.slice(0, 21)}+`, { form: "invalid", reason: "malformed" }],
  ["/clip", "#a-b.k1abc.x", { form: "invalid", reason: "malformed" }],
  ["/clip", "#.w1abc", { form: "invalid", reason: "unsupported" }],
  ["/clip", "#bad_name.w1abc", { form: "invalid", reason: "unsupported" }],
  ["/a-b", "", { form: "invalid", reason: "malformed" }],
  ["/a-b", "#c-d", { form: "invalid", reason: "malformed" }],
  ["/clips", "#a-b", { form: "invalid", reason: "malformed" }],
  ["/", "#a-b", { form: "invalid", reason: "malformed" }],
];

const atEveryBasePath = BASE_PATHS.flatMap((basePath) =>
  LOCATIONS.map(([path, hash, read]) => [`${basePath}${path}`, hash, read] as const),
);

describe("clipInLocation", () => {
  it.each(atEveryBasePath)("reads %s %j as %j", (pathname, hash, read) => {
    expect(clipInLocation(pathname, hash)).toEqual(read);
  });

  it.each(BASE_PATHS)(
    "reads back the name and secret in each path it writes, below %j",
    (basePath) => {
      for (const name of ["my-clip", "a", "0-9"]) {
        for (const secret of [null, SECRET]) {
          const link = new URL(`https://h${basePath}${clipLinkPath(name, secret)}`);
          expect(clipInLocation(link.pathname, link.hash)).toEqual({ form: "link", name, secret });
        }
      }
    },
  );

  it("writes the name, and the secret after it, in the link's fragment", () => {
    expect(clipLinkPath("my-clip")).toBe("/clip#my-clip");
    expect(clipLinkPath("my-clip", SECRET)).toBe(`/clip#my-clip.k1${SECRET}`);
  });
});

describe("CLIP_NAME_IN_LOCATION", () => {
  /** Evaluates the source as the inline script does, at a page's location. */
  const nameAt = (pathname: string, hash: string): unknown =>
    new Function("location", `return ${CLIP_NAME_IN_LOCATION}`)({ pathname, hash });

  it.each(atEveryBasePath)(
    "gives the name clipInLocation reads at %s %j",
    (pathname, hash, read) => {
      expect(nameAt(pathname, hash)).toBe(read.form === "invalid" ? null : read.name);
    },
  );
});
