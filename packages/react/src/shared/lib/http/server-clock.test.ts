import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ServerClock from "./server-clock";

// The offset is module state: each test takes a fresh copy, with no date noted yet.
let clock: typeof ServerClock;
beforeEach(async () => {
  vi.resetModules();
  clock = await import("./server-clock");
});

describe("serverNow", () => {
  it("is this device's time until a server date is noted", () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:10:00Z") });
    expect(clock.serverNow()).toBe(Date.parse("2026-01-01T00:10:00Z"));
  });

  it("follows the server's clock when this device's runs ahead", () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:10:00Z") }); // ten minutes fast
    const now = Date.now();
    clock.noteServerDate("Thu, 01 Jan 2026 00:00:00 GMT", now - 100, now + 100);
    // The header's whole second, read as its middle, at the round trip's middle.
    expect(clock.serverNow()).toBe(Date.parse("2026-01-01T00:00:00.500Z"));
  });

  it("ignores a response that took long, like one held while the page was frozen", () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00Z") });
    clock.noteServerDate(new Date(Date.now()).toUTCString(), Date.now(), Date.now());
    const before = clock.serverNow();
    const sentAt = Date.now() - 600_000;
    clock.noteServerDate(new Date(Date.now() - 300_000).toUTCString(), sentAt, Date.now());
    expect(clock.serverNow()).toBe(before);
  });

  it("ignores a missing or unreadable header", () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00Z") });
    clock.noteServerDate(new Date(Date.now() - 600_000).toUTCString(), Date.now(), Date.now());
    const before = clock.serverNow();
    clock.noteServerDate(null, Date.now(), Date.now());
    clock.noteServerDate("not a date", Date.now(), Date.now());
    expect(clock.serverNow()).toBe(before);
  });
});
