import type { RealtimeDriver } from "@copypaste/protocol/realtime-drivers";
import { BROADCAST_PATH, type ServerBroadcast } from "@copypaste/protocol/wire";
import { BROADCAST_TIMEOUT_MS } from "../broadcast-timeout.ts";

/**
 * CopyPaste's realtime server (`apps/realtime-node`), through its `POST /broadcast` with the secret
 * it shares (`serverSecret`, its REALTIME_SERVER_SECRET): it sends on any channel, events ones
 * included.
 */
export function copypasteRealtimeServer({
  httpOrigin,
  serverSecret,
}: {
  httpOrigin: string;
  serverSecret: string;
}): RealtimeDriver {
  return {
    async broadcast(topic, event, payload) {
      const body: ServerBroadcast = { topic, event, payload };
      const res = await fetch(`${httpOrigin}${BROADCAST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${serverSecret}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Realtime broadcast failed (${res.status})`);
    },
  };
}
