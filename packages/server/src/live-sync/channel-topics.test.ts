import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clipTopics } from "./channel-topics.ts";

describe("clipTopics", () => {
  const SECRET = "s".repeat(32);
  const CLIP_ID = "6f1c1a52-0a43-4c55-9a7e-2f0b1c2d3e4f";
  const OTHER_ID = "0d2e3f40-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
  const of = (slug: string, id: string | null = CLIP_ID, burn = false, secret = SECRET) =>
    clipTopics({ slug, clip: id === null ? null : { id, burn_after_read: burn } }, secret);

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

  it("gives each clip under a name, burning or not, and the free name, channels of their own", () => {
    const all = [
      of("plans", null),
      of("plans", CLIP_ID),
      of("plans", CLIP_ID, true),
      of("plans", OTHER_ID),
    ];
    const topics = all.flatMap(({ topic, eventsTopic }) => [topic, eventsTopic]);
    expect(new Set(topics).size).toBe(topics.length);
  });

  it("can't be computed from the clip name without the server's secret", () => {
    const { topic } = of("secret-plans", null);
    expect(of("secret-plans", null, false, "t".repeat(32)).topic).not.toBe(topic);
    const unkeyed = createHash("sha256").update("free:secret-plans").digest("hex");
    expect(topic).not.toBe(`clip-${unkeyed.slice(0, 40)}`);
  });

  it("keeps each subject's topics as devices open across a deploy know them", () => {
    const keyed = (seed: string) =>
      createHmac("sha256", SECRET).update(seed).digest("hex").slice(0, 40);
    const expected = (seed: string) => ({
      topic: `clip-${keyed(seed)}`,
      eventsTopic: `clip-events-${keyed(`events:${seed}`)}`,
    });
    expect(of("plans", null)).toEqual(expected("free:plans"));
    expect(of("plans")).toEqual(expected(`clip:${CLIP_ID}:open:plans`));
    expect(of("plans", CLIP_ID, true)).toEqual(expected(`clip:${CLIP_ID}:burn:plans`));
  });
});
