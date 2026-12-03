import { describe, expect, it } from "vitest";
import { CHANNEL_SUBJECT_CASES, channelSplitMismatches, type SubjectClip } from "./topic-cases.ts";

/** The label `CHANNEL_SUBJECT_CASES` gives `clip`, by `which` of them. */
const labelOf = (clip: SubjectClip | null, which: "channel" | "notice") =>
  CHANNEL_SUBJECT_CASES.find((c) => JSON.stringify(c.clip) === JSON.stringify(clip))?.[which] ?? "";

describe("channelSplitMismatches", () => {
  it("names nothing of channels split as the labels are", () => {
    const split = channelSplitMismatches(
      (clip) => labelOf(clip, "channel"),
      (clip) => labelOf(clip, "notice"),
    );
    expect(split).toEqual([]);
  });

  it("names each pair split otherwise, channels and notices apart", () => {
    // One channel for every clip but the free name's, and a notice channel for each.
    const split = channelSplitMismatches(
      (clip) => (clip === null ? "free" : "one"),
      (clip) => JSON.stringify(clip),
    );
    expect(split).toContain("channel: a plain clip / it, burning");
    expect(split).toContain("notice: a plain clip / it, burning");
    expect(split).not.toContain("channel: the free name / a plain clip");
    // Every pair of the 12 clips shares a channel, of different labels each but 3 pairs; every
    // pair of the 11 subjects of the first clip has notices apart, of one label.
    expect(split).toHaveLength(66 - 3 + 55);
  });
});
