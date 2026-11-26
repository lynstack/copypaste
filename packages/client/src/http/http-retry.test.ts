import { describe, expect, it } from "vitest";
import { isTransientStatus, parseRetryAfter } from "./http-retry.ts";

describe("isTransientStatus", () => {
  it.each([0, 408, 429, 500, 502, 503, 504])("treats %i as worth retrying", (status) => {
    expect(isTransientStatus(status)).toBe(true);
  });

  it.each([400, 403, 404, 409, 413])("treats %i as final", (status) => {
    expect(isTransientStatus(status)).toBe(false);
  });
});

describe("parseRetryAfter", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");

  it("reads a delay in seconds", () => {
    expect(parseRetryAfter("7", now)).toBe(7_000);
  });

  it("reads an HTTP date", () => {
    expect(parseRetryAfter("Thu, 01 Jan 2026 00:00:30 GMT", now)).toBe(30_000);
  });

  it("waits no time for a date already past", () => {
    expect(parseRetryAfter("Wed, 31 Dec 2025 23:59:00 GMT", now)).toBe(0);
  });

  it.each([null, "", "soon", "-1", "1.5", "Someday GMT"])("ignores %j", (header) => {
    expect(parseRetryAfter(header, now)).toBeNull();
  });
});
