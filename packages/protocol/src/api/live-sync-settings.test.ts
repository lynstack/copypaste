import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { REALTIME_DRIVERS } from "../realtime-drivers.ts";
import { LiveSyncResponse, LiveSyncSettings } from "./live-sync-settings.ts";

describe("LiveSyncSettings", () => {
  it.each([
    { driver: "supabase", url: "https://p.supabase.co", publishableKey: "sb_publishable_key" },
    { driver: "copypaste", url: "wss://realtime.example" },
  ])("takes what a client needs for $driver", (settings) => {
    expect(v.parse(LiveSyncSettings, settings)).toEqual(settings);
  });

  it("names every realtime driver, and only those", () => {
    const drivers = LiveSyncSettings.options.map((option) => option.entries.driver.literal);
    expect(drivers.toSorted()).toEqual([...REALTIME_DRIVERS].toSorted());
  });

  it.each([
    { driver: "supabase", url: "https://p.supabase.co" },
    { driver: "copypaste" },
    { driver: "other", url: "wss://x" },
  ])("refuses settings a client couldn't connect with: %j", (settings) => {
    expect(v.safeParse(LiveSyncSettings, settings).success).toBe(false);
  });
});

describe("LiveSyncResponse", () => {
  it("says null when the site has no live sync", () => {
    expect(v.parse(LiveSyncResponse, { liveSync: null })).toEqual({ liveSync: null });
  });
});
