// Every realtime server's transport, for a client that reaches any site, whichever server it
// names (the CLI). A site's own page loads only its host's (`createRealtimeClients`).
import type { ConnectTransport, RealtimeTransport, TransportOf } from "@copypaste/client/realtime";
import type { LiveSyncSettings } from "@copypaste/protocol/api";
import type { RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import { copypasteRealtimeClient } from "./copypaste/client.ts";
import { supabaseRealtimeClient } from "./supabase/client.ts";

const TRANSPORTS: { [D in RealtimeDriverName]: TransportOf<D> } = {
  supabase: supabaseRealtimeClient,
  copypaste: copypasteRealtimeClient,
};

/** How to connect to the realtime server `settings` name, configured with `settings` whole. */
export function connectTransport(settings: LiveSyncSettings): ConnectTransport {
  // The transport listed by a server's name takes that server's settings, which these are.
  const transport = TRANSPORTS[settings.driver] as RealtimeTransport<LiveSyncSettings>;
  return transport.configure(settings);
}
