import { clipTopics, type ChannelSubject } from "./channel-topics.ts";
import type { LiveSync } from "./live-sync.ts";

/**
 * Sends a message to every device on the private events channel of `subject` (a clip, or a free
 * name): the one channel devices can receive on but never send to. Throws if the realtime
 * server refuses it.
 */
export async function broadcastToClip(
  liveSync: Pick<LiveSync, "driver" | "topicSecret">,
  subject: ChannelSubject,
  event: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const { eventsTopic } = clipTopics(subject, liveSync.topicSecret());
  await liveSync.driver().broadcast(eventsTopic, event, payload);
}
