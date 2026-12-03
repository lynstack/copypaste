"use client";

import { liveSyncSettings } from "@copypaste/client/live-sync-settings";
import { grantRunsLow, type JoinStatus } from "@copypaste/client/realtime";
import { PEER_EVENTS, SERVER_EVENTS, type ClipMessage, type LinkRealtimeGrant } from "#/shared/api";
import { clientConfig } from "#/shared/config";
import { hear } from "./hear";
import { connectRealtimeClient } from "./realtime-clients";

/**
 * A watch's state: "connecting" until both the clip's channel and its events have answered its
 * join; "live" once it hears both; "offline" while either dropped or never joined.
 */
export type WatchStatus = "connecting" | "live" | "offline";

/** A read-only link's watch of a clip, as `watchAsReader` starts it. */
export type ReaderWatch = {
  /** The clip whose channels these are, as the first grant names it. */
  forClip: LinkRealtimeGrant["forClip"];
  close: () => void;
};

/**
 * Follows a clip live as a read-only link's holder, unseen: hears what its devices type on the
 * clip's channel, which it watches without joining its presence or sending anything, and what
 * the server announces on its events channel. Rejects if the transport's settings are missing,
 * the host installs no transport for them, or the first `grant` fails.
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
  const connect = await connectRealtimeClient(liveSyncSettings(clientConfig()));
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
  const joined: Record<"watched" | "events", boolean | undefined> = {
    watched: undefined,
    events: undefined,
  };
  const joinedAs = (which: keyof typeof joined) => (status: JoinStatus) => {
    if (ended) return;
    joined[which] = status === "joined";
    if (which === "events" && joined.events) options.onEventsJoined();
    if (joined.watched === false || joined.events === false) options.onStatus("offline");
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
