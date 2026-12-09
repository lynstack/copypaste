import { describe, expect, it } from "vitest";
import { LINK_KINDS } from "./access.ts";
import {
  CLIP_NAME_IN_LOCATION,
  clipInLocation,
  clipAddressPath,
  type ClipLocation,
  holderLinkPath,
  linkFitsEncryption,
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
  ["/clip", "#.w1abc", { form: "invalid", reason: "incomplete" }],
  ["/clip", `#.w1${SECRET}`, { form: "holder", kind: "write", secret: SECRET, encrypted: false }],
  ["/clip", `#.w1${SECRET}.e1`, { form: "holder", kind: "write", secret: SECRET, encrypted: true }],
  ["/clip", `#.r1${SECRET}.e1`, { form: "holder", kind: "read", secret: SECRET, encrypted: true }],
  ["/clip", `#.w1${SECRET}.e2`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#.w1${SECRET}.e1x`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#.w1${SECRET}.e1.e1`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#.w1abc.e1`, { form: "invalid", reason: "incomplete" }],
  ["/clip", `#a-b.e1`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#a-b.k1${SECRET}.e1`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#.w1${SECRET}.k1${SECRET}`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#.x1${SECRET}`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#.r1${SECRET}`, { form: "holder", kind: "read", secret: SECRET, encrypted: false }],
  ["/clip", "#.r1AbC_-9", { form: "invalid", reason: "incomplete" }],
  ["/clip", "#.r1", { form: "invalid", reason: "incomplete" }],
  ["/clip", `#.r1${SECRET}.k1${SECRET}`, { form: "invalid", reason: "unsupported" }],
  ["/clip", `#a-b.r1${SECRET}`, { form: "invalid", reason: "unsupported" }],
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
          const link = new URL(`https://h${basePath}${clipAddressPath(name, secret)}`);
          expect(clipInLocation(link.pathname, link.hash)).toEqual({ form: "link", name, secret });
        }
      }
    },
  );

  it.each(BASE_PATHS)(
    "reads back the kind of each holder's link it writes and what it carries, below %j",
    (basePath) => {
      for (const kind of LINK_KINDS) {
        for (const encrypted of [false, true]) {
          const held = { secret: SECRET, encrypted };
          const link = new URL(`https://h${basePath}${holderLinkPath(kind, held)}`);
          expect(clipInLocation(link.pathname, link.hash)).toEqual({
            form: "holder",
            kind,
            ...held,
          });
        }
      }
    },
  );

  it("writes a holder's link as its kind's part and its secret, with no name", () => {
    const held = { secret: SECRET, encrypted: false };
    expect(holderLinkPath("read", held)).toBe(`/clip#.r1${SECRET}`);
    expect(holderLinkPath("write", held)).toBe(`/clip#.w1${SECRET}`);
  });

  it("ends an encrypted clip's holder's link in the part that says so", () => {
    const held = { secret: SECRET, encrypted: true };
    expect(holderLinkPath("read", held)).toBe(`/clip#.r1${SECRET}.e1`);
    expect(holderLinkPath("write", held)).toBe(`/clip#.w1${SECRET}.e1`);
  });

  it.each([
    [true, "key-id", true],
    [false, null, true],
    [true, null, false],
    [false, "key-id", false],
  ])("a link saying encrypted %j fits a clip under key %j: %j", (encrypted, keyId, fits) => {
    expect(linkFitsEncryption({ secret: SECRET, encrypted }, keyId)).toBe(fits);
  });

  it("writes the name, and the secret after it, in the link's fragment", () => {
    expect(clipAddressPath("my-clip")).toBe("/clip#my-clip");
    expect(clipAddressPath("my-clip", SECRET)).toBe(`/clip#my-clip.k1${SECRET}`);
  });
});

describe("CLIP_NAME_IN_LOCATION", () => {
  /** Evaluates the source as the inline script does, at a page's location. */
  const nameAt = (pathname: string, hash: string): unknown =>
    new Function("location", `return ${CLIP_NAME_IN_LOCATION}`)({ pathname, hash });

  it.each(atEveryBasePath)(
    "gives the name clipInLocation reads at %s %j",
    (pathname, hash, read) => {
      expect(nameAt(pathname, hash)).toBe(read.form === "link" ? read.name : null);
    },
  );
});
