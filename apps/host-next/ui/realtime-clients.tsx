"use client";

import {
  createRealtimeClients,
  type InstalledRealtimeClients,
} from "@lynstack/copypaste/react/realtime-clients";

/**
 * The transports of the realtime servers this host installs, as NEXT_PUBLIC_REALTIME_DRIVER
 * picks (none: the host runs without live sync). The browser downloads only the one chosen.
 */
export const INSTALLED_CLIENTS: InstalledRealtimeClients = {
  supabase: async () =>
    (await import("@lynstack/copypaste/realtime/supabase/client")).supabaseRealtimeClient,
  copypaste: async () =>
    (await import("@lynstack/copypaste/realtime/copypaste/client")).copypasteRealtimeClient,
};

/** Gives the pages `INSTALLED_CLIENTS`, rendered by the root layout. */
export const RealtimeClients = createRealtimeClients(INSTALLED_CLIENTS);
