"use client";

import { supabaseRealtimeSocketUrl } from "@copypaste/client/live-sync-settings";
import {
  checkConnectionWhenShown,
  reconnectDelay,
  type ConnectTransport,
  type JoinStatus,
  type PresenceState,
  type RealtimeTransport,
  type TransportChannel,
} from "@copypaste/client/realtime";
import type { REALTIME_SUBSCRIBE_STATES, RealtimeChannel } from "@supabase/realtime-js";

// Clip channels are private: RLS admits only a token the CopyPaste API grants to clients that may
// read the clip. Only realtime-js is loaded, not the whole supabase-js client.

const loadRealtime = () => import("@supabase/realtime-js");

/** Each status realtime-js reports a channel's join with, as a `JoinStatus`. */
const JOIN_STATUSES: Record<`${REALTIME_SUBSCRIBE_STATES}`, JoinStatus> = {
  SUBSCRIBED: "joined",
  CHANNEL_ERROR: "ended",
  TIMED_OUT: "ended",
  CLOSED: "ended",
};

function asTransportChannel(channel: RealtimeChannel): TransportChannel {
  return {
    onBroadcast: (event, hear) => {
      channel.on("broadcast", { event }, ({ payload }) => hear(payload));
    },
    onPresenceSync: (hear) => {
      channel.on("presence", { event: "sync" }, () =>
        hear(channel.presenceState() as PresenceState),
      );
    },
    join: (onStatus) => {
      channel.subscribe((status) => {
        // A status a later realtime-js adds is none of these, and is left unreported.
        const joinStatus: JoinStatus | undefined = JOIN_STATUSES[status];
        if (joinStatus) onStatus(joinStatus);
      });
    },
    track: async (payload) => (await channel.track(payload)) === "ok",
    send: (event, payload) => {
      void channel.send({ type: "broadcast", event, payload });
    },
  };
}

/** Where the Supabase project is: its URL, and the publishable key the browser joins with. */
export type SupabaseSettings = { url: string; publishableKey: string };

export const supabaseRealtimeClient: RealtimeTransport<SupabaseSettings> = {
  preload() {
    loadRealtime().catch(() => {});
  },
  configure({ url, publishableKey: apikey }): ConnectTransport {
    return async (token) => {
      const { RealtimeClient } = await loadRealtime();
      // realtime-js asks for the token on connect and on every heartbeat.
      const client = new RealtimeClient(supabaseRealtimeSocketUrl(url), {
        params: { apikey },
        accessToken: token,
        // realtime-js counts its tries from 1.
        reconnectAfterMs: (tries) => reconnectDelay(tries - 1),
      });
      // The token is first asked for when the socket opens, after a join; without this the join
      // goes out as anon and the private channel refuses it.
      await client.setAuth();
      const stopChecking = checkConnectionWhenShown(client);
      const channels: RealtimeChannel[] = [];
      return {
        channel(topic, options) {
          const channel = client.channel(topic, {
            config: {
              private: true,
              broadcast: { self: false },
              ...(options ? { presence: { key: options.presenceKey } } : {}),
            },
          });
          channels.push(channel);
          return asTransportChannel(channel);
        },
        close() {
          stopChecking();
          for (const channel of channels) void client.removeChannel(channel);
          client.disconnect();
        },
      };
    };
  },
};
