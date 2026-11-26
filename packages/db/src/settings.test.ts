import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { PoolerName, PoolMax, PostgresUrl, PostgrestUrl } from "./settings.ts";

describe("PostgresUrl", () => {
  it.each([
    ["postgresql://app:secret@db:5432/copypaste", true],
    ["postgres://db/copypaste", true],
    ["mysql://db/copypaste", false],
    ["postgres://db/copy paste", false],
  ])("takes %j: %s", (url, taken) => {
    const result = v.safeParse(PostgresUrl, url);
    expect(result.success).toBe(taken);
    if (!taken) {
      expect(result.issues?.map((issue) => issue.message)).toEqual([
        "must be a postgres:// or postgresql:// URL",
      ]);
    }
  });
});

describe("PostgrestUrl", () => {
  it.each([
    ["https://example.supabase.co/rest/v1", true],
    ["http://postgrest:3000", true],
    ["ftp://api.example.com", false],
    ["api.example.com", false],
  ])("takes %j: %s", (url, taken) => {
    const result = v.safeParse(PostgrestUrl, url);
    expect(result.success).toBe(taken);
    if (!taken) {
      expect(new Set(result.issues?.map((issue) => issue.message))).toEqual(
        new Set(["must be an http(s) URL, e.g. https://api.example.com"]),
      );
    }
  });

  it.each([
    ["https://api.example.com/", "https://api.example.com"],
    [" https://example.supabase.co/rest/v1// ", "https://example.supabase.co/rest/v1"],
  ])("reads %j without a slash last: %j", (url, read) => {
    expect(v.parse(PostgrestUrl, url)).toBe(read);
  });
});

describe("PoolMax", () => {
  it.each([
    ["1", 1],
    ["1000", 1000],
    ["0", null],
    ["1001", null],
    ["2.5", null],
    ["ten", null],
  ])("reads %j as %j", (text, max) => {
    const result = v.safeParse(PoolMax, text);
    expect(result.success ? result.output : null).toBe(max);
    if (max === null) {
      expect(result.issues?.map((issue) => issue.message)).toEqual([
        "must be a whole number from 1 to 1000",
      ]);
    }
  });
});

describe("PoolerName", () => {
  it("reads a pooler's mode, refusing a mode with none", () => {
    expect(v.parse(PoolerName, "transaction")).toBe("transaction");
    expect(v.safeParse(PoolerName, "statement").issues?.map((issue) => issue.message)).toEqual([
      "must be one of session, transaction",
    ]);
  });
});
