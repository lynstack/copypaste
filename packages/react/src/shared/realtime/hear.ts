import type { TransportChannel } from "@copypaste/client/realtime";
import { parseClipMessage, type ClipMessage } from "#/shared/api";

/** Passes each message of `kinds` heard on `on` to `onMessage`, those it can read. */
export function hear(
  on: Pick<TransportChannel, "onBroadcast">,
  kinds: readonly ClipMessage["event"][],
  onMessage: (message: ClipMessage) => void,
) {
  for (const event of kinds) {
    on.onBroadcast(event, (payload) => {
      const message = parseClipMessage(event, payload);
      if (message) onMessage(message);
    });
  }
}
