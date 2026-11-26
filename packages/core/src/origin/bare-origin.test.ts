import { describe, expect, it } from "vitest";
import { isBareOrigin, isRealtimeOrigin } from "./bare-origin.ts";

describe("isBareOrigin", () => {
  it.each(["https://files.example.com", "http://localhost:8787", "http://127.0.0.1:54321"])(
    "takes %j",
    (origin) => expect(isBareOrigin(origin)).toBe(true),
  );

  it.each([
    "files.example.com",
    "https://Files.example.com",
    "https://files.example.com/",
    "https://files.example.com;",
    "https://files.example.com https://evil.example",
    "https://user@files.example.com",
    "https://files.example.com:443",
    "ftp://files.example.com",
  ])("refuses %j", (value) => expect(isBareOrigin(value)).toBe(false));
});

describe("isRealtimeOrigin", () => {
  it.each(["wss://realtime.example.com", "ws://localhost:27101"])("takes %j", (origin) =>
    expect(isRealtimeOrigin(origin)).toBe(true),
  );

  it.each([
    "https://realtime.example.com",
    "wss://*",
    "wss://*.example.com",
    "wss://realtime.example.com;frame-src",
    "wss://realtime.example.com/",
    "wss://a_b.example.com",
    "",
  ])("refuses %j", (value) => expect(isRealtimeOrigin(value)).toBe(false));
});
