import { createHash, createHmac } from "node:crypto";
import {
  CHANNEL_SUBJECT_CASES,
  channelSplitMismatches,
  type SubjectClip,
  type SubjectLink,
} from "@copypaste/protocol/topic-cases";
import { describe, expect, it } from "vitest";
import { channelMark, clipTopics, type ChannelSubject } from "./channel-topics.ts";

const SECRET = "s".repeat(32);

describe("clipTopics", () => {
  const CLIP_ID = "6f1c1a52-0a43-4c55-9a7e-2f0b1c2d3e4f";
  const OTHER_ID = "0d2e3f40-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
  const KEY_ID = "AAAAAAAAAAAAAAAAAAAAAA==";
  /** A link id for each label the shared cases give their links. */
  const LINK_IDS: Record<SubjectLink["id"], string> = {
    a: "8b3f2a10-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
    b: "1a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d",
    w: "f0e1d2c3-b4a5-4c6d-8e7f-a0b1c2d3e4f6",
  };
  type Links = NonNullable<ChannelSubject["clip"]>["clip_links"];
  const of = (
    slug: string,
    id: string | null = CLIP_ID,
    burn = false,
    secret = SECRET,
    keyId: string | null = KEY_ID,
    links: Links = [],
  ) =>
    clipTopics(
      {
        slug,
        clip:
          id === null
            ? null
            : {
                id,
                burn_after_read: burn,
                encrypted: keyId !== null,
                key_id: keyId,
                clip_links: links,
              },
      },
      secret,
    );
  const linksOf = (clip: SubjectClip | null): Links =>
    (clip?.links ?? []).map((link) => ({ link_id: LINK_IDS[link.id], kind: link.kind }));

  it("is stable and doesn't contain the clip name", () => {
    expect(of("secret-plans")).toEqual(of("secret-plans"));
    expect(of("secret-plans").topic).toMatch(/^clip-[0-9a-f]{40}$/);
    expect(of("secret-plans").eventsTopic).toMatch(/^clip-events-[0-9a-f]{40}$/);
    expect(JSON.stringify(of("secret-plans"))).not.toContain("secret");
    expect(of("a").topic).not.toBe(of("b").topic);
    expect(of("secret-plans").eventsTopic).not.toBe(
      of("secret-plans").topic.replace("clip-", "clip-events-"),
    );
  });

  it("splits the subjects of the shared cases as their labels do", () => {
    const subject = (clip: SubjectClip | null) =>
      of(
        "plans",
        clip && (clip.made === "first" ? CLIP_ID : OTHER_ID),
        clip?.burnAfterRead,
        SECRET,
        clip?.keyId ?? null,
        linksOf(clip),
      );
    const noticeOf = (clip: SubjectClip | null) => subject(clip).noticeTopic;
    const topicOf = (clip: SubjectClip | null) => subject(clip).topic;
    const eventsOf = (clip: SubjectClip | null) => subject(clip).eventsTopic;
    expect(channelSplitMismatches(topicOf, noticeOf)).toEqual([]);
    expect(channelSplitMismatches(eventsOf, noticeOf)).toEqual([]);
    // Nor does any subject's channel, events or notices share a topic with another kind's.
    const all = CHANNEL_SUBJECT_CASES.map(({ clip }) => subject(clip));
    const topics = new Set(all.map((t) => t.topic));
    const events = new Set(all.map((t) => t.eventsTopic));
    const notices = new Set(all.map((t) => t.noticeTopic));
    expect(new Set([...topics, ...events, ...notices]).size).toBe(
      topics.size + events.size + notices.size,
    );
  });

  it("can't be computed from the clip name without the server's secret", () => {
    const { topic } = of("secret-plans", null);
    expect(of("secret-plans", null, false, "t".repeat(32)).topic).not.toBe(topic);
    const unkeyed = createHash("sha256").update("free:secret-plans").digest("hex");
    expect(topic).not.toBe(`clip-${unkeyed.slice(0, 40)}`);
  });

  it("spells each subject's topics as devices open across a deploy know them", () => {
    const keyed = (seed: string) =>
      createHmac("sha256", SECRET).update(seed).digest("hex").slice(0, 40);
    const expected = (seed: string, noticeSeed: string) => ({
      topic: `clip-${keyed(seed)}`,
      eventsTopic: `clip-events-${keyed(`events:${seed}`)}`,
      noticeTopic: `clip-events-${keyed(`notice:${noticeSeed}`)}`,
    });
    const notice = `clip:${CLIP_ID}:plans`;
    expect(of("plans", null)).toEqual(expected("free:plans", "free:plans"));
    expect(of("plans")).toEqual(expected(`clip:${CLIP_ID}:open:${KEY_ID}::plans`, notice));
    expect(of("plans", CLIP_ID, true)).toEqual(
      expected(`clip:${CLIP_ID}:burn:${KEY_ID}::plans`, notice),
    );
    expect(of("plans", CLIP_ID, false, SECRET, null)).toEqual(
      expected(`clip:${CLIP_ID}:open:plain::plans`, notice),
    );
    const read = [
      { link_id: LINK_IDS.b, kind: "read" as const },
      { link_id: LINK_IDS.w, kind: "write" as const },
      { link_id: LINK_IDS.a, kind: "read" as const },
    ];
    expect(of("plans", CLIP_ID, false, SECRET, null, read)).toEqual(
      expected(`clip:${CLIP_ID}:open:plain:${LINK_IDS.b},${LINK_IDS.a}:plans`, notice),
    );
  });
});

describe("channelMark", () => {
  const clip = (links: NonNullable<ChannelSubject["clip"]>["clip_links"] = []) => ({
    id: "6f1c1a52-0a43-4c55-9a7e-2f0b1c2d3e4f",
    burn_after_read: false,
    encrypted: false,
    key_id: null,
    clip_links: links,
  });
  const READ = { link_id: "8b3f2a10-1c2d-4e5f-8a9b-0c1d2e3f4a5b", kind: "read" as const };

  // Its devices join again exactly when the clip's channels move.
  it.each<[string, NonNullable<ChannelSubject["clip"]>, boolean]>([
    ["the same clip", clip(), true],
    ["it burning", { ...clip(), burn_after_read: true }, false],
    ["it under a key", { ...clip(), encrypted: true, key_id: "AAAAAAAAAAAAAAAAAAAAAA==" }, false],
    ["it with a read link", clip([READ]), false],
    ["it with a write link", clip([{ ...READ, kind: "write" }]), true],
  ])("is a plain clip's for %s exactly when its topics are", (_, other, same) => {
    const topicsMatch =
      clipTopics({ slug: "plans", clip: clip() }, SECRET).topic ===
      clipTopics({ slug: "plans", clip: other }, SECRET).topic;
    expect(channelMark(clip()) === channelMark(other)).toBe(same);
    expect(topicsMatch).toBe(same);
  });

  it("names neither the clip's name nor its topics", () => {
    const mark = channelMark(clip([READ]));
    expect(mark).toMatch(/^[0-9a-f]{16}$/);
    const { topic, eventsTopic } = clipTopics({ slug: "plans", clip: clip([READ]) }, SECRET);
    expect([topic, eventsTopic].join()).not.toContain(mark);
  });
});
