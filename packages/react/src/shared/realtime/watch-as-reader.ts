"use client";

import { grantRunsLow, type JoinStatus } from "@copypaste/client/realtime";
import { PEER_EVENTS, SERVER_EVENTS, type ClipMessage, type LinkRealtimeGrant } from "#/shared/api";
import { hear } from "./hear";
import { type ChannelStatus, statusOfEnd } from "./realtime";
import { connectHostRealtime } from "./realtime-clients";

/**
 * A watch's state: "connecting" until both the clip's channel and its events have answered its
 * join; "live" once it hears both; "offline" while either dropped or never joined, or the limit of
 * the realtime server's that ended them.
 */
export type WatchStatus = Exclude<ChannelStatus, "full" | "unavailable">;

/** Whether a channel's join answered, and not as joined. */
const hasEnded = (status: JoinStatus | undefined): status is Exclude<JoinStatus, "joined"> =>
  status !== undefined && status !== "joined";

/** A read-only link's watch of a clip, as `watchAsReader` starts it. */
export type ReaderWatch = {
  /** The clip whose channels these are, as the first grant names it. */
  forClip: LinkRealtimeGrant["forClip"];
  close: () => void;
};

/**
 * Follows a clip live as a read-only link's holder, unseen: hears what its devices type on the
 * clip's channel, which it watches without joining its presence or sending anything, and what
 * the server announces on its events channel. Rejects as `connectHostRealtime` does (a host
 * without live sync, settings missing, no transport installed for them), or if the first `grant`
 * fails.
 */
export async function watchAsReader(options: {
  /** Asks the API for a token to watch with (`api.byLink.realtimeGrant`). */
  grant: () => Promise<LinkRealtimeGrant>;
  /** Each message heard: a device's on the clip's channel, the server's on its events one. */
  onMessage: (message: ClipMessage) => void;
  /** The events channel joined, again too: what the server announced before it went unheard. */
  onEventsJoined: () => void;
  onStatus: (status: WatchStatus) => void;
}): Promise<ReaderWatch> {
  const connect = await connectHostRealtime();
  const first = await options.grant();
  let grant = first;
  let ended = false;
  const connection = await connect(async () => {
    if (grantRunsLow(grant)) grant = await options.grant();
    return grant.token;
  });
  const watched = connection.channel(first.watchTopic);
  const events = connection.channel(first.eventsTopic);
  hear(watched, PEER_EVENTS, options.onMessage);
  hear(events, SERVER_EVENTS, options.onMessage);
  /** Each channel's join, as it last answered; undefined until it has. */
  const joined: Record<"watched" | "events", JoinStatus | undefined> = {
    watched: undefined,
    events: undefined,
  };
  const joinedAs = (which: keyof typeof joined) => (status: JoinStatus) => {
    if (ended) return;
    joined[which] = status;
    if (which === "events" && status === "joined") options.onEventsJoined();
    // The newest first: a limit met on a retry is told over the drop before it.
    const down = [status, joined.watched, joined.events].find(hasEnded);
    if (down) options.onStatus(statusOfEnd(down));
    else if (joined.watched && joined.events) options.onStatus("live");
  };
  options.onStatus("connecting");
  watched.join(joinedAs("watched"));
  events.join(joinedAs("events"));
  return {
    forClip: first.forClip,
    close() {
      ended = true;
      connection.close();
    },
  };
}
