import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { BucketName, PathStyle, PublicOrigin, S3Endpoint } from "./settings.ts";

const refusal = (schema: v.GenericSchema<string, unknown>, value: string) =>
  new Set(v.safeParse(schema, value).issues?.map((issue) => issue.message));

describe("BucketName", () => {
  it("takes a name that can be part of a host name, refusing any other", () => {
    expect(v.parse(BucketName, "files.example-1")).toBe("files.example-1");
    for (const name of ["MyBucket", "x https://evil.example; img-src *", "ab"]) {
      expect(refusal(BucketName, name), name).toEqual(
        new Set(["must be 3 to 63 lowercase letters, digits, dots or hyphens"]),
      );
    }
  });
});

describe("S3Endpoint", () => {
  it("reads an endpoint with its path", () => {
    expect(v.parse(S3Endpoint, "http://127.0.0.1:54321/storage/v1/s3").href).toBe(
      "http://127.0.0.1:54321/storage/v1/s3",
    );
  });

  it.each(["s3.example.com", "ftp://s3.example.com", "https://s3.example.com/?x=1"])(
    "refuses %s",
    (endpoint) => {
      expect(refusal(S3Endpoint, endpoint)).toEqual(
        new Set(["must be an http(s) URL with no query, e.g. https://s3.us-east-1.amazonaws.com"]),
      );
    },
  );
});

describe("PublicOrigin", () => {
  it.each([
    ["https://files.example.com", "https://files.example.com"],
    ["http://localhost:8787", "http://localhost:8787"],
    ["localhost:8787", "https://localhost:8787"],
  ])("reads %s as %s", (value, origin) => {
    expect(v.parse(PublicOrigin, value)).toBe(origin);
  });

  it.each([
    "https://Files.example.com",
    "https://files.example.com/",
    "https://files.example.com 'unsafe-eval'",
    "https://user@files.example.com",
    "ftp://files.example.com",
    "files.example.com;",
  ])("refuses %s, which a CSP could carry more of", (value) => {
    expect(refusal(PublicOrigin, value)).toEqual(
      new Set([
        "must be a host name, e.g. files.example.com, or an origin, e.g. http://localhost:8787",
      ]),
    );
  });
});

describe("PathStyle", () => {
  it("reads true or false, refusing anything else", () => {
    expect(v.parse(PathStyle, "true")).toBe(true);
    expect(v.parse(PathStyle, "false")).toBe(false);
    expect(refusal(PathStyle, "yes")).toEqual(new Set(["must be true or false"]));
  });
});
