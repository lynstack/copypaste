import { describe, expect, it } from "vitest";
import { LiveSyncLimitError } from "./realtime-transport.ts";

describe("LiveSyncLimitError", () => {
  it.each([
    ["addressFull", "this network has as many live sync connections as the site allows"],
    ["addressSpent", "this network has used its live sync for today"],
    ["siteSpent", "the site has used its live sync for today"],
  ] as const)("names %s and says it in words", (limit, message) => {
    expect(new LiveSyncLimitError(limit)).toMatchObject({
      name: "LiveSyncLimitError",
      limit,
      message,
    });
  });
});
