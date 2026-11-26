import { copypasteRealtimeClient } from "@lynstack/copypaste/realtime/copypaste/client";
import { supabaseRealtimeClient } from "@lynstack/copypaste/realtime/supabase/client";
import { expect, it } from "vitest";
import { INSTALLED_CLIENTS } from "./realtime-clients";

it.each([
  ["supabase", INSTALLED_CLIENTS.supabase, supabaseRealtimeClient],
  ["copypaste", INSTALLED_CLIENTS.copypaste, copypasteRealtimeClient],
])("loads the %s transport from its own subpath", async (_, load, transport) => {
  expect(await load?.()).toBe(transport);
});
