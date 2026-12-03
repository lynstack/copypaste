import { describe, expect, it } from "vitest";
import { channelsAgainst, type ChannelsOf } from "./channel-move.ts";

const CLIP: ChannelsOf = { createdAt: "t1", keyId: "k1", burnAfterRead: false, channel: "m1" };

describe("channelsAgainst", () => {
  it.each<[string, Partial<ChannelsOf>, ReturnType<typeof channelsAgainst>]>([
    ["the same channels of the same clip", {}, "same"],
    ["other channels of the same clip, setting and key", { channel: "m2" }, "moved"],
    ["another clip", { createdAt: "t2", channel: "m2" }, "another"],
    ["another key", { keyId: null, channel: "m2" }, "another"],
    ["another burn-after-read setting", { burnAfterRead: true, channel: "m2" }, "another"],
    ["a setting not told, on other channels", { burnAfterRead: null, channel: "m2" }, "moved"],
    ["a setting left out, on the same channels", { burnAfterRead: undefined }, "same"],
    ["no channel named", { channel: null }, "unknown"],
  ])("tells %s as %s", (_, loaded, outcome) => {
    expect(channelsAgainst(CLIP, { ...CLIP, ...loaded })).toBe(outcome);
    expect(channelsAgainst({ ...CLIP, ...loaded }, CLIP)).toBe(outcome);
  });
});
