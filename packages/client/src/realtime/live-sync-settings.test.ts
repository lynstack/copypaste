import { LoggableError } from "@copypaste/logger/exception";
import { describe, expect, it } from "vitest";
import {
  connectOrigins,
  liveSyncSettings,
  LiveSyncSetupError,
  preconnectOrigin,
  realtimeDriverOf,
  stunServersOf,
  supabaseRealtimeSocketUrl,
} from "./live-sync-settings.ts";

describe("connectOrigins", () => {
  it.each([
    [
      "Supabase's project: its origin, and its websocket's",
      {
        realtimeDriver: "supabase",
        supabaseUrl: "https://p.supabase.co/",
        supabasePublishableKey: "sb_publishable_key",
      },
      ["https://p.supabase.co", "wss://p.supabase.co"],
    ],
    [
      "a local Supabase",
      { realtimeDriver: "supabase", supabaseUrl: "http://127.0.0.1:54321" },
      ["http://127.0.0.1:54321", "ws://127.0.0.1:54321"],
    ],
    ["no Supabase project, which is no error", { realtimeDriver: "supabase" }, []],
    ["nothing on a host that names nothing, which runs without live sync", {}, []],
    [
      "nothing on a host that runs without live sync, whatever else it names",
      { realtimeDriver: "none", supabaseUrl: "https://p.supabase.co", realtimeUrl: "not a url" },
      [],
    ],
    [
      "CopyPaste's own realtime server",
      { realtimeDriver: "copypaste", realtimeUrl: "wss://rt.example", supabaseUrl: "https://p" },
      ["wss://rt.example"],
    ],
  ])("allows %s", (_, host, origins) => {
    expect(connectOrigins(host)).toEqual(origins);
  });

  it("names the origin of the websocket the Supabase transport opens", () => {
    const [, socket] = connectOrigins({
      realtimeDriver: "supabase",
      supabaseUrl: "https://p.supabase.co",
    });
    expect(new URL(supabaseRealtimeSocketUrl("https://p.supabase.co")).origin).toBe(socket);
  });

  it.each([
    [{ realtimeDriver: "copypaste" }, "Missing the realtime server's URL"],
    [
      { realtimeDriver: "supabase", supabaseUrl: "not a url" },
      "The Supabase URL must be an http:// or https:// URL",
    ],
  ])("refuses %j", (host, message) => {
    expect(() => connectOrigins(host)).toThrow(new LiveSyncSetupError(message));
  });
});

describe("preconnectOrigin", () => {
  it.each([
    [
      "Supabase's project",
      { realtimeDriver: "supabase", supabaseUrl: "https://p.supabase.co/" },
      "https://p.supabase.co",
    ],
    [
      "a local Supabase",
      { realtimeDriver: "supabase", supabaseUrl: "http://127.0.0.1:54321" },
      "http://127.0.0.1:54321",
    ],
    ["no Supabase project, which is no error", { realtimeDriver: "supabase" }, null],
    ["nothing on a host that names nothing, which runs without live sync", {}, null],
    [
      "nothing on a host that runs without live sync, whatever else it names",
      { realtimeDriver: "none", supabaseUrl: "https://p.supabase.co", realtimeUrl: "not a url" },
      null,
    ],
    [
      "CopyPaste's own realtime server over TLS",
      { realtimeDriver: "copypaste", realtimeUrl: "wss://rt.example", supabaseUrl: "https://p" },
      "https://rt.example",
    ],
    [
      "CopyPaste's own realtime server without TLS",
      { realtimeDriver: "copypaste", realtimeUrl: "ws://127.0.0.1:27101" },
      "http://127.0.0.1:27101",
    ],
  ])("names %s", (_, host, origin) => {
    expect(preconnectOrigin(host)).toBe(origin);
  });

  it.each([
    [{ realtimeDriver: "copypaste" }, "Missing the realtime server's URL"],
    [
      { realtimeDriver: "supabase", supabaseUrl: "not a url" },
      "The Supabase URL must be an http:// or https:// URL",
    ],
    [{ realtimeDriver: "nope" }, "The realtime driver must be one of supabase, copypaste, none"],
  ])("refuses %j", (host, message) => {
    expect(() => preconnectOrigin(host)).toThrow(new LiveSyncSetupError(message));
  });
});

describe("liveSyncSettings", () => {
  it.each([
    [
      "Supabase's project",
      {
        realtimeDriver: "supabase",
        supabaseUrl: "https://p.supabase.co",
        supabasePublishableKey: "sb_publishable_key",
      },
      { driver: "supabase", url: "https://p.supabase.co", publishableKey: "sb_publishable_key" },
    ],
    [
      "CopyPaste's own realtime server",
      { realtimeDriver: "copypaste", realtimeUrl: "wss://rt.example", supabaseUrl: "https://p" },
      { driver: "copypaste", url: "wss://rt.example" },
    ],
  ])("names %s with what a client needs of it", (_, host, settings) => {
    expect(liveSyncSettings(host)).toEqual(settings);
  });

  it.each([
    [
      { realtimeDriver: "supabase", supabaseUrl: "https://p.supabase.co" },
      "Missing the Supabase URL or publishable key",
    ],
    [
      { realtimeDriver: "supabase", supabasePublishableKey: "sb_publishable_key" },
      "Missing the Supabase URL or publishable key",
    ],
    [{ realtimeDriver: "copypaste" }, "Missing the realtime server's URL"],
    [{ realtimeDriver: "pusher" }, "The realtime driver must be one of supabase, copypaste, none"],
    [
      {
        realtimeDriver: "supabase",
        supabaseUrl: "not a url",
        supabasePublishableKey: "sb_publishable_key",
      },
      "The Supabase URL must be an http:// or https:// URL",
    ],
    [
      {
        realtimeDriver: "supabase",
        supabaseUrl: "ftp://p.supabase.co",
        supabasePublishableKey: "sb_publishable_key",
      },
      "The Supabase URL must be an http:// or https:// URL",
    ],
    [
      { realtimeDriver: "copypaste", realtimeUrl: "https://rt.example" },
      "The realtime server's URL must be a ws:// or wss:// origin",
    ],
    [
      { realtimeDriver: "copypaste", realtimeUrl: "wss://rt.example/socket" },
      "The realtime server's URL must be a ws:// or wss:// origin",
    ],
  ])("refuses %j as set up wrong, saying what is missing or wrong", (host, message) => {
    expect(() => liveSyncSettings(host)).toThrow(new LiveSyncSetupError(message));
    expect(() => liveSyncSettings(host)).toThrow(LiveSyncSetupError);
  });

  it("names none for a host that runs without live sync, which is set up right", () => {
    expect(liveSyncSettings({ realtimeDriver: "none" })).toBeNull();
    // Whatever else it names: a Supabase project its database is in, or a URL left over.
    const leftOver = { supabaseUrl: "https://p.supabase.co", realtimeUrl: "not a url" };
    expect(liveSyncSettings({ realtimeDriver: "none", ...leftOver })).toBeNull();
  });

  it("refuses as an error a log line carries the message of, which quotes no value", () => {
    const read = () =>
      liveSyncSettings({
        realtimeDriver: "supabase",
        supabaseUrl: "ftp://secret",
        supabasePublishableKey: "a",
      });
    expect(read).toThrow(LoggableError);
    expect(read).not.toThrow(/secret/);
  });
});

describe("realtimeDriverOf", () => {
  it.each(["supabase", "copypaste"] as const)("takes the host's driver %s", (driver) => {
    expect(realtimeDriverOf({ realtimeDriver: driver })).toBe(driver);
  });

  // [the host's setting] Unset, a host runs without live sync, as one that says so.
  it.each([{ realtimeDriver: "none" }, { realtimeDriver: "" }, {}])(
    "names no driver for a host that runs without live sync: %j",
    (host) => {
      expect(realtimeDriverOf(host)).toBeNull();
      expect(liveSyncSettings({ ...host, supabaseUrl: "https://p.supabase.co" })).toBeNull();
    },
  );
});

describe("stunServersOf", () => {
  it("lists the servers set, and none when none is", () => {
    expect(stunServersOf({ stunUrls: "stun:a.example:3478, stuns:b.example" })).toEqual([
      "stun:a.example:3478",
      "stuns:b.example",
    ]);
    expect(stunServersOf({})).toEqual([]);
    expect(stunServersOf({ stunUrls: "" })).toEqual([]);
  });

  it("throws a setup error naming the rule, never the value, for a list it can't read", () => {
    const read = () => stunServersOf({ stunUrls: "turn:secret.example" });
    expect(read).toThrow(LiveSyncSetupError);
    expect(read).toThrow(/^The STUN servers must be up to 4 stun: or stuns: URLs/);
    expect(read).not.toThrow(/secret/);
  });
});
