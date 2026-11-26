import { describe, expect, it, vi } from "vitest";
import { copypasteRealtimeClient } from "./copypaste/client.ts";
import { connectTransport } from "./live-sync.ts";
import { supabaseRealtimeClient } from "./supabase/client.ts";

describe("the transport", () => {
  it.each([
    [
      {
        driver: "supabase" as const,
        url: "https://p.supabase.co",
        publishableKey: "sb_publishable_key",
      },
      supabaseRealtimeClient,
    ],
    [{ driver: "copypaste" as const, url: "wss://rt.example" }, copypasteRealtimeClient],
  ])("connects by the settings' driver, configured with them whole: %j", (settings, transport) => {
    const configure = vi.spyOn(transport, "configure");
    connectTransport(settings);
    expect(configure.mock.calls).toEqual([[settings]]);
  });
});
