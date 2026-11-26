import { describe, expect, it } from "vitest";
import { extendedExpiry, initialExpiry, isExpired } from "./expiry.ts";

const NOW = Date.parse("2026-01-01T00:00:00.000Z");
const MIN = 60_000;
const LONGEST = 7 * 24 * 60;
const iso = (ms: number) => new Date(ms).toISOString();

describe("initialExpiry", () => {
  it("uses the given ttl", () => {
    expect(initialExpiry(60, NOW)).toBe(iso(NOW + 60 * MIN));
  });

  it("returns null for clips that never expire", () => {
    expect(initialExpiry(null, NOW)).toBeNull();
  });
});

describe("extendedExpiry", () => {
  it("adds time to a future expiry", () => {
    expect(extendedExpiry(iso(NOW + 10 * MIN), 15, LONGEST, NOW)).toBe(iso(NOW + 25 * MIN));
  });

  it("adds time to now when the expiry is already past", () => {
    expect(extendedExpiry(iso(NOW - 5 * MIN), 15, LONGEST, NOW)).toBe(iso(NOW + 15 * MIN));
  });

  it("never shortens an expiry already past the cap, as after the site offers less", () => {
    const beyond = iso(NOW + (LONGEST + 60) * MIN);
    expect(extendedExpiry(beyond, 15, LONGEST, NOW)).toBe(beyond);
  });

  it("caps the result at the maximum lifetime from now", () => {
    const almostMax = iso(NOW + (LONGEST - 1) * MIN);
    expect(extendedExpiry(almostMax, 60, LONGEST, NOW)).toBe(iso(NOW + LONGEST * MIN));
  });
});

describe("isExpired", () => {
  it("is expired exactly at the expiry time", () => {
    expect(isExpired(iso(NOW), NOW)).toBe(true);
    expect(isExpired(iso(NOW + 1), NOW)).toBe(false);
  });
});
