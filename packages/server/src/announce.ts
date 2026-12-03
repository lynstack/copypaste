import type { ServerClipMessage } from "@copypaste/protocol/api";
import { broadcastToClip } from "./live-sync/broadcast.ts";
import type { ChannelSubject } from "./live-sync/channel-topics.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Tells the devices on the channels of `clip` about a change, after the response; nothing when
 * live sync isn't set up. `clip` is the clip as the change committed over (null: the free name's,
 * for a create): the `announce_on` a write returns, read under the clip's lock; for a write
 * conditional on the clip's version, which every write of its links moves, the clip it was
 * checked against; for an append, a slot added or a reveal, the clip its SQL function returns,
 * read under the lock. A failure is logged, without the clip name, and the request still
 * succeeds.
 */
export function announce(
  deps: ServerDeps,
  slug: string,
  clip: ChannelSubject["clip"],
  message: ServerClipMessage,
): void {
  const liveSync = deps.liveSync();
  if (!liveSync) return;
  const subject = {
    slug,
    clip: clip && {
      id: clip.id,
      burn_after_read: clip.burn_after_read,
      encrypted: clip.encrypted,
      key_id: clip.key_id,
      clip_links: clip.clip_links,
    },
  };
  deps.after(async () => {
    try {
      await broadcastToClip(liveSync, subject, message);
    } catch (err) {
      deps.log("announce_error", { error: err });
    }
  });
}
