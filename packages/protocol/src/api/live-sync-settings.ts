import { API_PATHS } from "@copypaste/core/paths";
import * as v from "valibot";
import type { RealtimeDriverName } from "../realtime-drivers.ts";

/** What a client needs to reach each realtime server, by its driver's name. */
const SETTINGS_OF = {
  supabase: v.object({
    driver: v.literal("supabase"),
    url: v.string(),
    publishableKey: v.string(),
  }),
  copypaste: v.object({ driver: v.literal("copypaste"), url: v.string() }),
} satisfies Record<RealtimeDriverName, v.GenericSchema<{ driver: RealtimeDriverName }>>;

/** How a client reaches the server's live sync: Supabase's project, or our realtime server. */
export const LiveSyncSettings = v.variant("driver", Object.values(SETTINGS_OF));
export type LiveSyncSettings = v.InferOutput<typeof LiveSyncSettings>;

/** Where a client that isn't the site's page (the CLI) asks how to reach live sync. */
export const LIVE_SYNC_PATH = API_PATHS.liveSync;

/** Body of `GET /api/live-sync`: null when the site sets up no live sync a client can reach. */
export const LiveSyncResponse = v.object({ liveSync: v.nullable(LiveSyncSettings) });
export type LiveSyncResponse = v.InferOutput<typeof LiveSyncResponse>;
