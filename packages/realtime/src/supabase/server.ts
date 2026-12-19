import type { RealtimeDriver } from "@copypaste/protocol/realtime-drivers";
import { BROADCAST_TIMEOUT_MS } from "../broadcast-timeout.ts";

/**
 * Supabase Realtime, through its REST API with the project's secret key, sent as the API key
 * alone (its gateway turns it into the service role's JWT), which bypasses the channel's RLS:
 * the server sends on channels no device token may send on.
 */
export function supabaseRealtimeServer({
  url,
  secretKey: key,
}: {
  url: string;
  secretKey: string;
}): RealtimeDriver {
  return {
    async broadcast(topic, event, payload) {
      const res = await fetch(
        `${url}/realtime/v1/api/broadcast/${topic}/events/${event}?private=true`,
        {
          method: "POST",
          headers: {
            apikey: key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
        },
      );
      if (!res.ok) throw new Error(`Realtime broadcast failed (${res.status})`);
    },
  };
}
