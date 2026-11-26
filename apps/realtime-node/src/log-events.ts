// The realtime server's log events, with the fields each may carry: never a topic, a token or a
// payload.
import { failure } from "@copypaste/logger/logger";
import type { HubStats } from "./hub.ts";

export const REALTIME_LOG_EVENTS = {
  realtime_server_started: {
    level: "info" as const,
    describe: ({ port }: { port: number }) => ({
      message: "Realtime server listening",
      attributes: { "server.port": port },
    }),
  },
  realtime_server_error: failure("error", "The realtime server failed to handle a request"),
  realtime_stats: {
    level: "info" as const,
    describe: ({ connections, channels, largestChannel }: HubStats) => ({
      message: "Realtime server's connections and channels",
      attributes: {
        "realtime.connections": connections,
        "realtime.channels": channels,
        "realtime.largest_channel_members": largestChannel,
      },
    }),
  },
};
