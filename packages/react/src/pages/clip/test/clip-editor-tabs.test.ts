import { describe, expect, it } from "vitest";
import { SAVE_DEBOUNCE_MS } from "../model/text/autosave";
import { BROADCAST_INTERVAL_MS, FIRST_BROADCAST_DELAY_MS } from "../model/text/live-text";

describe("pastTypingBroadcast", () => {
  // Tests of what the channel hears wait that long, and read the server as not saved yet.
  it("passes the latest typing broadcast before the debounced save goes out", () => {
    expect(FIRST_BROADCAST_DELAY_MS).toBeLessThanOrEqual(BROADCAST_INTERVAL_MS);
    expect(BROADCAST_INTERVAL_MS).toBeLessThan(SAVE_DEBOUNCE_MS);
  });
});
