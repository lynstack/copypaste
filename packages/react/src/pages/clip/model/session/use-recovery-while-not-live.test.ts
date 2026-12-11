import { describe, expect, it } from "vitest";
import type { ChannelStatus } from "#/shared/realtime";
import { statusWhileRecovering } from "./use-recovery-while-not-live";

describe("statusWhileRecovering", () => {
  it.each<[ChannelStatus, ChannelStatus, ChannelStatus]>([
    // While down, a retry that only began changes nothing shown.
    ["offline", "connecting", "offline"],
    ["full", "connecting", "full"],
    ["addressFull", "connecting", "addressFull"],
    ["addressSpent", "connecting", "addressSpent"],
    ["siteSpent", "connecting", "siteSpent"],
    ["live", "connecting", "connecting"],
    // Its outcome does.
    ["offline", "live", "live"],
    ["full", "live", "live"],
    ["siteSpent", "live", "live"],
    ["addressFull", "addressSpent", "addressSpent"],
    ["addressSpent", "offline", "offline"],
    // Full stays what is told while a retry finds nothing better to say.
    ["full", "offline", "full"],
    ["full", "unavailable", "full"],
    ["full", "addressSpent", "addressSpent"],
  ])("shows %s, then told %s, as %s", (current, next, shown) => {
    expect(statusWhileRecovering(current, next)).toBe(shown);
  });
});
