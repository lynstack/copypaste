import { LoggableError } from "@copypaste/logger/exception";
import { describe, expect, it } from "vitest";
import {
  connectOrigins,
  liveSyncSettings,
  LiveSyncSetupError,
  preconnectOrigin,
  realtimeDriverOf,
  supabaseRealtimeSocketUrl,
} from "./live-sync-settings.ts";

describe("connectOrigins", () => {
  it.each([
    [
      "Supabase's project: its origin, and its websocket's",
      { supabaseUrl: "https://p.supabase.co/", supabasePublishableKey: "sb_publishable_key" },
      ["https://p.supabase.co", "wss://p.supabase.co"],
    ],
    [
      "a local Supabase",
      { supabaseUrl: "http://127.0.0.1:54321" },
      ["http://127.0.0.1:54321", "ws://127.0.0.1:54321"],
    ],
    ["no Supabase project, which is no error", {}, []],
    [
      "CopyPaste's own realtime server",
      { realtimeDriver: "copypaste", realtimeUrl: "wss://rt.example", supabaseUrl: "https://p" },
      ["wss://rt.example"],
    ],
  ])("allows %s", (_, host, origins) => {
    expect(connectOrigins(host)).toEqual(origins);
  });

  it("names the origin of the websocket the Supabase transport opens", () => {
    const [, socket] = connectOrigins({ supabaseUrl: "https://p.supabase.co" });
    expect(new URL(supabaseRealtimeSocketUrl("https://p.supabase.co")).origin).toBe(socket);
  });

  it.each([
    [{ realtimeDriver: "copypaste" }, "Missing the realtime server's URL"],
    [{ supabaseUrl: "not a url" }, "The Supabase URL must be an http:// or https:// URL"],
  ])("refuses %j", (host, message) => {
    expect(() => connectOrigins(host)).toThrow(new LiveSyncSetupError(message));
  });
});

describe("preconnectOrigin", () => {
  it.each([
    ["Supabase's project", { supabaseUrl: "https://p.supabase.co/" }, "https://p.supabase.co"],
    ["a local Supabase", { supabaseUrl: "http://127.0.0.1:54321" }, "http://127.0.0.1:54321"],
    ["no Supabase project, which is no error", {}, null],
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
    [{ supabaseUrl: "not a url" }, "The Supabase URL must be an http:// or https:// URL"],
    [{ realtimeDriver: "nope" }, "The realtime driver must be one of supabase, copypaste"],
  ])("refuses %j", (host, message) => {
    expect(() => preconnectOrigin(host)).toThrow(new LiveSyncSetupError(message));
  });
});

describe("liveSyncSettings", () => {
  it.each([
    [
      "Supabase's project, the default",
      { supabaseUrl: "https://p.supabase.co", supabasePublishableKey: "sb_publishable_key" },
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
    [{ supabaseUrl: "https://p.supabase.co" }, "Missing the Supabase URL or publishable key"],
    [
      { supabasePublishableKey: "sb_publishable_key" },
      "Missing the Supabase URL or publishable key",
    ],
    [{ realtimeDriver: "copypaste" }, "Missing the realtime server's URL"],
    [{ realtimeDriver: "pusher" }, "The realtime driver must be one of supabase, copypaste"],
    [
      { supabaseUrl: "not a url", supabasePublishableKey: "sb_publishable_key" },
      "The Supabase URL must be an http:// or https:// URL",
    ],
    [
      { supabaseUrl: "ftp://p.supabase.co", supabasePublishableKey: "sb_publishable_key" },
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

  it("refuses as an error a log line carries the message of, which quotes no value", () => {
    const read = () =>
      liveSyncSettings({ supabaseUrl: "ftp://secret", supabasePublishableKey: "a" });
    expect(read).toThrow(LoggableError);
    expect(read).not.toThrow(/secret/);
  });
});

describe("realtimeDriverOf", () => {
  it("takes the host's driver, or the default when unset", () => {
    expect(realtimeDriverOf({ realtimeDriver: "copypaste" })).toBe("copypaste");
    expect(realtimeDriverOf({ realtimeDriver: "" })).toBe("supabase");
    expect(realtimeDriverOf({})).toBe("supabase");
  });
});
