import type { ClipMessage } from "@copypaste/protocol/api";
import { broadcastToClip } from "./live-sync/broadcast.ts";
import type { ChannelSubject } from "./live-sync/channel-topics.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Tells the devices on the channel of `clip` as it was before the change (null: the free name's,
 * for a create) about it, after the response; nothing when live sync isn't set up. A failure is
 * logged, without the clip name, and the request still succeeds.
 */
export function announce(
  deps: ServerDeps,
  slug: string,
  clip: ChannelSubject["clip"],
  message: ClipMessage,
): void {
  const liveSync = deps.liveSync();
  if (!liveSync) return;
  const subject = { slug, clip: clip && { id: clip.id, burn_after_read: clip.burn_after_read } };
  deps.after(async () => {
    try {
      await broadcastToClip(liveSync, subject, message.event, message.payload);
    } catch (err) {
      deps.log("announce_error", { error: err });
    }
  });
}
