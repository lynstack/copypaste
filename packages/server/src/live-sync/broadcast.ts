import { noticeOf, type ServerClipMessage } from "@copypaste/protocol/api";
import { clipTopics, type ChannelSubject } from "./channel-topics.ts";
import type { LiveSync } from "./live-sync.ts";

/**
 * Sends a message to every device on the private events channel of `subject` (a clip, or a free
 * name): the one channel devices can receive on but never send to; of an encrypted clip, its
 * notice (`noticeOf`) on its notice channel too, for the devices proving none of its key. Throws
 * if the realtime server refuses either.
 */
export async function broadcastToClip(
  liveSync: Pick<LiveSync, "driver" | "topicSecret">,
  subject: ChannelSubject,
  message: ServerClipMessage,
): Promise<void> {
  const { eventsTopic, noticeTopic } = clipTopics(subject, liveSync.topicSecret());
  const driver = liveSync.driver();
  const sending = [driver.broadcast(eventsTopic, message.event, message.payload)];
  if (subject.clip?.encrypted) {
    const notice = noticeOf(message);
    sending.push(driver.broadcast(noticeTopic, notice.event, notice.payload));
  }
  await Promise.all(sending);
}
