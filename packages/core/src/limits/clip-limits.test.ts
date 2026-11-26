import { describe, expect, it } from "vitest";
import {
  BROADCAST_MAX_BYTES,
  BURN_FILE_GRACE_MINUTES,
  burnedFilesUntil,
  fitsBroadcast,
} from "./clip-limits.ts";

describe("fitsBroadcast", () => {
  it("takes a change up to the channel's cap, and none past it", () => {
    expect(fitsBroadcast("A".repeat(BROADCAST_MAX_BYTES))).toBe(true);
    expect(fitsBroadcast("A".repeat(BROADCAST_MAX_BYTES + 1))).toBe(false);
  });
});

describe("burnedFilesUntil", () => {
  it("keeps a burned clip's files for the grace period after its burn", () => {
    expect(burnedFilesUntil(1_000)).toBe(1_000 + BURN_FILE_GRACE_MINUTES * 60_000);
  });
});
