import type { ClientConfig } from "@copypaste/client/client-config";
import { LiveSyncSetupError } from "@copypaste/client/live-sync-settings";
import { LiveSyncResponse } from "@copypaste/protocol/api";
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { createLiveSync, type LiveSyncRouteConfig } from "./live-sync";

const log = vi.fn<LiveSyncRouteConfig["log"]>();
const on = (client: ClientConfig): LiveSyncRouteConfig => ({ client: () => client, log });

const answer = async (config: LiveSyncRouteConfig) =>
  v.parse(LiveSyncResponse, await createLiveSync(config)().json());

describe("GET /api/live-sync", () => {
  it.each([
    [
      {
        basePath: "",
        supabaseUrl: "https://p.supabase.co",
        supabasePublishableKey: "sb_publishable_key",
      },
      { driver: "supabase", url: "https://p.supabase.co", publishableKey: "sb_publishable_key" },
    ],
    [
      { basePath: "", realtimeDriver: "copypaste", realtimeUrl: "wss://rt.example" },
      { driver: "copypaste", url: "wss://rt.example" },
    ],
  ])("names the live sync the site's page reaches: %j", async (client, liveSync) => {
    expect(await answer(on(client))).toEqual({ liveSync });
    expect(log).not.toHaveBeenCalled();
  });

  it("says null, logging nothing, for a site that names no live sync", async () => {
    expect(await answer(on({ basePath: "" }))).toEqual({ liveSync: null });
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    { basePath: "", realtimeDriver: "copypaste" },
    { basePath: "", realtimeDriver: "pusher", realtimeUrl: "wss://rt.example" },
    { basePath: "", supabaseUrl: "https://p.supabase.co" },
  ])("says null for live sync a client can't reach, and logs it: %j", async (client) => {
    expect(await answer(on(client))).toEqual({ liveSync: null });
    expect(log.mock.calls).toEqual([
      ["live_sync_config_error", { error: expect.any(LiveSyncSetupError) }],
    ]);
  });

  it("throws any other failure, rather than answering it as no live sync", async () => {
    const broken = new TypeError("broken");
    const config: LiveSyncRouteConfig = {
      client: () => {
        throw broken;
      },
      log,
    };
    expect(() => createLiveSync(config)()).toThrow(broken);
    expect(log).not.toHaveBeenCalled();
  });
});
