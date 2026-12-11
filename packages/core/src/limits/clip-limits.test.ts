import { describe, expect, it } from "vitest";
import {
  BROADCAST_MAX_BYTES,
  BURN_FILE_GRACE_MINUTES,
  burnedFilesUntil,
  DATABASE_FULL_SHARE,
  ADVISED_ADDRESS_DAILY_CLIP_BYTES,
  ADVISED_ADDRESS_DAILY_READ_BYTES,
  ADVISED_ADDRESS_DAILY_REWRITE_BYTES,
  ENCRYPTION_OVERHEAD_BYTES as OVERHEAD,
  FILE_CHUNK_BYTES as CHUNK,
  fitsBroadcast,
  plainFileBytes,
  sealedFileBytes,
  SUPABASE_FREE_DATABASE_BYTES,
  SUPABASE_FREE_MONTHLY_EGRESS_BYTES,
} from "./clip-limits.ts";

describe("fitsBroadcast", () => {
  it("takes a change up to the channel's cap, and none past it", () => {
    expect(fitsBroadcast("A".repeat(BROADCAST_MAX_BYTES))).toBe(true);
    expect(fitsBroadcast("A".repeat(BROADCAST_MAX_BYTES + 1))).toBe(false);
  });
});

describe("the advised amounts of an address's day", () => {
  it("stop new clips from one address alone in no two days of a database of Supabase Free's size", () => {
    const day = ADVISED_ADDRESS_DAILY_CLIP_BYTES + ADVISED_ADDRESS_DAILY_REWRITE_BYTES;
    expect(2 * day).toBeLessThan(SUPABASE_FREE_DATABASE_BYTES * DATABASE_FULL_SHARE);
  });
});

describe("an address's advised day of reads", () => {
  it("never spends what Supabase Free sends in a month, read each day of it", () => {
    expect(31 * ADVISED_ADDRESS_DAILY_READ_BYTES).toBeLessThan(SUPABASE_FREE_MONTHLY_EGRESS_BYTES);
  });
});

describe("burnedFilesUntil", () => {
  it("keeps a burned clip's files for the grace period after its burn", () => {
    expect(burnedFilesUntil(1_000)).toBe(1_000 + BURN_FILE_GRACE_MINUTES * 60_000);
  });
});

describe("sealedFileBytes", () => {
  it.each([
    ["an empty file, in one chunk", 0, 1],
    ["one byte", 1, 1],
    ["a chunk less a byte", CHUNK - 1, 1],
    ["a whole chunk, with none after it", CHUNK, 1],
    ["a chunk and a byte", CHUNK + 1, 2],
    ["three whole chunks", 3 * CHUNK, 3],
    ["three chunks and a byte", 3 * CHUNK + 1, 4],
  ])("adds each chunk's IV and tag to %s, which plainFileBytes takes off", (_, plain, chunks) => {
    expect(sealedFileBytes(plain)).toBe(plain + chunks * OVERHEAD);
    expect(plainFileBytes(sealedFileBytes(plain))).toBe(plain);
  });

  it.each([0, 1, OVERHEAD - 1])(
    "counts no file in %i stored bytes, too few for a chunk",
    (size) => {
      expect(plainFileBytes(size)).toBe(0);
    },
  );
});
