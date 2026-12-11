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
    describe: ({
      connections,
      channels,
      largestChannel,
      closedOverBudget,
      refusedJoins,
      refusedConnections,
    }: HubStats & { refusedConnections: number }) => ({
      message: "Realtime server's connections and channels, and what it refused since it started",
      attributes: {
        "realtime.connections": connections,
        "realtime.channels": channels,
        "realtime.largest_channel_members": largestChannel,
        "realtime.connections_closed_over_budget": closedOverBudget,
        "realtime.joins_refused": refusedJoins,
        "realtime.connections_refused": refusedConnections,
      },
    }),
  },
};
