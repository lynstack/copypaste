import { beforeEach, describe, expect, it } from "vitest";
import { broadcastToClip } from "./broadcast.ts";
import { clipTopics } from "./channel-topics.ts";

/** What the stub driver was asked to send, and how it responds. */
const sent = {
  messages: [] as unknown[][],
  refusal: null as Error | null,
};

const SECRET = "s".repeat(32);
const liveSync = {
  topicSecret: () => SECRET,
  driver: () => ({
    async broadcast(...message: unknown[]) {
      sent.messages.push(message);
      if (sent.refusal) throw sent.refusal;
    },
  }),
};

beforeEach(() => {
  sent.messages = [];
  sent.refusal = null;
});

describe("broadcastToClip", () => {
  it("sends on the clip's events channel by its hashed topic, never its name", async () => {
    const subject = {
      slug: "secret-name",
      clip: {
        id: "6f1c1a52-0a43-4c55-9a7e-2f0b1c2d3e4f",
        burn_after_read: false,
        encrypted: false,
        key_id: null,
        clip_links: [],
      },
    };
    await broadcastToClip(liveSync, subject, { event: "changed", payload: {} });
    const { topic, eventsTopic } = clipTopics(subject, SECRET);
    expect(sent.messages).toEqual([[eventsTopic, "changed", {}]]);
    expect(eventsTopic).not.toBe(topic);
    expect(JSON.stringify(sent.messages)).not.toContain("secret-name");
  });

  it("throws what the realtime server's refusal raised", async () => {
    sent.refusal = new Error("Realtime broadcast failed (401)");
    const changed = { event: "changed", payload: {} } as const;
    await expect(broadcastToClip(liveSync, { slug: "a", clip: null }, changed)).rejects.toBe(
      sent.refusal,
    );
  });
});
