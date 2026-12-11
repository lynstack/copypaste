import { FRAME_BUDGET, MAX_FRAME_BYTES } from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import { BROADCAST_MAX_BYTES, MAX_SEALED_CURSOR_BYTES } from "#/shared/config";
import { BROADCAST_INTERVAL_MS } from "./live-text";

// Our realtime server closes a connection that sends past `FRAME_BUDGET`, for good. These hold
// the page's own limits within it; that the page keeps to `BROADCAST_INTERVAL_MS` is
// clip-editor-live-sync.test.tsx's to show.

/** Room for what a broadcast carries beside its update and caret: its channel, event and ids. */
const ENVELOPE_BYTES = 1024;
const LARGEST_BROADCAST_BYTES = BROADCAST_MAX_BYTES + MAX_SEALED_CURSOR_BYTES + ENVELOPE_BYTES;
const BROADCASTS_PER_SECOND = 1000 / BROADCAST_INTERVAL_MS;

describe("the largest broadcast of typing, one each BROADCAST_INTERVAL_MS", () => {
  it("fits a frame, and the bytes a connection may send each second", () => {
    expect(LARGEST_BROADCAST_BYTES).toBeLessThanOrEqual(MAX_FRAME_BYTES);
    expect(LARGEST_BROADCAST_BYTES * BROADCASTS_PER_SECOND).toBeLessThanOrEqual(
      FRAME_BUDGET.bytes.perSecond,
    );
  });

  it("takes at most half the frames a connection may send each second", () => {
    // The other half is the device tracker's (device-tracker.test.ts).
    expect(BROADCASTS_PER_SECOND).toBeLessThanOrEqual(FRAME_BUDGET.frames.perSecond / 2);
  });
});
