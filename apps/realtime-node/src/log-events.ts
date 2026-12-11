// The realtime server's log events, with the fields each may carry: never a topic, a token or a
// payload.
import { failure } from "@copypaste/logger/logger";
import type { LiveSyncLimit } from "@copypaste/protocol/wire";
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
  realtime_day_spent: {
    level: "warn" as const,
    describe: () => ({
      message: "The server sent as much as it may today: live sync is off until the UTC day ends",
      attributes: {},
    }),
  },
  realtime_stats: {
    level: "info" as const,
    describe: ({
      connections,
      channels,
      largestChannel,
      closedOverBudget,
      refusedJoins,
      refusedConnections,
      unknownAddresses,
      stoppedAt,
      spentToday,
    }: HubStats & {
      refusedConnections: number;
      unknownAddresses: number;
      stoppedAt: Record<LiveSyncLimit, number>;
      spentToday: number;
    }) => ({
      message: "Realtime server's connections and channels, and what it refused since it started",
      attributes: {
        "realtime.connections": connections,
        "realtime.channels": channels,
        "realtime.largest_channel_members": largestChannel,
        "realtime.connections_closed_over_budget": closedOverBudget,
        "realtime.joins_refused": refusedJoins,
        "realtime.connections_refused": refusedConnections,
        "realtime.connections_without_address": unknownAddresses,
        "realtime.connections_stopped_address_full": stoppedAt.addressFull,
        "realtime.connections_stopped_address_spent": stoppedAt.addressSpent,
        "realtime.connections_stopped_site_spent": stoppedAt.siteSpent,
        "realtime.bytes_sent_today": spentToday,
      },
    }),
  },
};
