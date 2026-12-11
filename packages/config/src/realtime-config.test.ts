import { generateKeyPairSync } from "node:crypto";
import { publicJwkOf } from "@copypaste/protocol/settings";
import {
  DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  DEFAULT_REALTIME_MAX_CONNECTIONS,
  DEFAULT_REALTIME_PORT,
} from "@copypaste/protocol/wire";
import { describe, expect, it, vi } from "vitest";
import { defineRealtimeConfig } from "./realtime-config.ts";
import { env } from "./source.ts";

const appConfig = defineRealtimeConfig({
  port: env("PORT"),
  publicKey: env("REALTIME_PUBLIC_KEY"),
  serverSecret: env("REALTIME_SERVER_SECRET"),
  maxConnections: env("REALTIME_MAX_CONNECTIONS"),
  maxChannelMembers: env("REALTIME_MAX_CHANNEL_MEMBERS"),
  clientAddressHeader: env("CLIENT_ADDRESS_HEADER"),
  addressMaxConnections: env("REALTIME_ADDRESS_MAX_CONNECTIONS"),
  addressDailyMb: env("REALTIME_ADDRESS_DAILY_MB"),
  dailyMb: env("REALTIME_DAILY_MB"),
  log: {
    level: env("LOG_LEVEL"),
    format: env("LOG_FORMAT"),
    serviceName: env("OTEL_SERVICE_NAME"),
  },
});

describe("our realtime server's settings", () => {
  it("listens on the port set, else the default, refusing one that isn't a port", () => {
    vi.stubEnv("PORT", "");
    expect(appConfig.port()).toBe(DEFAULT_REALTIME_PORT);
    vi.stubEnv("PORT", "4000");
    expect(appConfig.port()).toBe(4000);
    for (const port of ["http", "65536", "99999", "x80", "80x"]) {
      vi.stubEnv("PORT", port);
      expect(() => appConfig.port(), port).toThrow("PORT must be a port number, e.g. 27101");
    }
  });

  it("reads the signing key's public half and the secret the app's server posts with", () => {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const signingJwk = { ...privateKey.export({ format: "jwk" }), kid: "k" };
    vi.stubEnv("REALTIME_PUBLIC_KEY", JSON.stringify(publicJwkOf(JSON.stringify(signingJwk))));
    vi.stubEnv("REALTIME_SERVER_SECRET", "s".repeat(32));
    expect(appConfig.publicJwk()).toEqual(publicJwkOf(JSON.stringify(signingJwk)));
    vi.stubEnv("REALTIME_PUBLIC_KEY", JSON.stringify(signingJwk));
    expect(() => appConfig.publicJwk()).toThrow(
      /^REALTIME_PUBLIC_KEY must be a P-256 public JWK, without "d"$/,
    );
    vi.stubEnv("REALTIME_PUBLIC_KEY", "");
    expect(() => appConfig.publicJwk()).toThrow(/^Missing REALTIME_PUBLIC_KEY$/);
    expect(appConfig.serverSecret()).toBe("s".repeat(32));
    vi.stubEnv("REALTIME_SERVER_SECRET", "");
    expect(() => appConfig.serverSecret()).toThrow(/^Missing REALTIME_SERVER_SECRET$/);
  });

  it.each([
    {
      name: "REALTIME_MAX_CONNECTIONS",
      read: appConfig.maxConnections,
      byDefault: DEFAULT_REALTIME_MAX_CONNECTIONS,
      other: appConfig.maxChannelMembers,
      otherByDefault: DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
    },
    {
      name: "REALTIME_MAX_CHANNEL_MEMBERS",
      read: appConfig.maxChannelMembers,
      byDefault: DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
      other: appConfig.maxConnections,
      otherByDefault: DEFAULT_REALTIME_MAX_CONNECTIONS,
    },
  ])(
    "holds as many connections as $name says, else its default",
    ({ name, read, byDefault, other, otherByDefault }) => {
      vi.stubEnv("REALTIME_MAX_CONNECTIONS", "");
      vi.stubEnv("REALTIME_MAX_CHANNEL_MEMBERS", "");
      expect(read()).toBe(byDefault);
      vi.stubEnv(name, "1");
      expect(read()).toBe(1);
      expect(other()).toBe(otherByDefault);
      vi.stubEnv(name, "999999999");
      expect(read()).toBe(999_999_999);
      for (const malformed of ["0", "-1", "1.5", "1e3", "ten", "01", "1000000000", " 5"]) {
        vi.stubEnv(name, malformed);
        expect(() => read(), malformed).toThrow(
          new RegExp(`^${name} must be a whole number, 1 or more$`),
        );
      }
    },
  );

  it("holds 2,000 connections, and 200 on a channel, by default", () => {
    expect(DEFAULT_REALTIME_MAX_CONNECTIONS).toBe(2000);
    expect(DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS).toBe(200);
  });

  describe("what each address, and all together, may hold and send", () => {
    /** The four variables, each unset but those given. */
    const usageLimits = (set: Record<string, string>) => {
      const names = [
        "CLIENT_ADDRESS_HEADER",
        "REALTIME_ADDRESS_MAX_CONNECTIONS",
        "REALTIME_ADDRESS_DAILY_MB",
        "REALTIME_DAILY_MB",
      ];
      for (const name of names) vi.stubEnv(name, set[name] ?? "");
      return appConfig.usageLimits();
    };
    const NONE = { addressConnections: null, addressDailyBytes: null, dailyBytes: null };
    const HEADER = { CLIENT_ADDRESS_HEADER: "Fly-Client-IP" };

    it.each([
      ["no limit unless one is set", {}, { addressHeader: null, limits: NONE }],
      ["no limit for a header alone", HEADER, { addressHeader: "fly-client-ip", limits: NONE }],
      [
        "each limit set",
        {
          ...HEADER,
          REALTIME_ADDRESS_MAX_CONNECTIONS: "30",
          REALTIME_ADDRESS_DAILY_MB: "300",
          REALTIME_DAILY_MB: "301",
        },
        {
          addressHeader: "fly-client-ip",
          limits: {
            addressConnections: 30,
            addressDailyBytes: 300_000_000,
            dailyBytes: 301_000_000,
          },
        },
      ],
      [
        "a day for all together without reading addresses",
        { REALTIME_DAILY_MB: "2000" },
        { addressHeader: null, limits: { ...NONE, dailyBytes: 2_000_000_000 } },
      ],
      [
        "an address's day alone",
        { ...HEADER, REALTIME_ADDRESS_DAILY_MB: "300" },
        { addressHeader: "fly-client-ip", limits: { ...NONE, addressDailyBytes: 300_000_000 } },
      ],
    ])("are %s", (_, set, expected) => {
      expect(usageLimits(set)).toEqual(expected);
    });

    it.each([
      [
        "an address's connections without the header",
        { REALTIME_ADDRESS_MAX_CONNECTIONS: "30" },
        /^REALTIME_ADDRESS_MAX_CONNECTIONS needs CLIENT_ADDRESS_HEADER: connections are counted by address$/,
      ],
      [
        "an address's day without the header",
        { REALTIME_ADDRESS_DAILY_MB: "300" },
        /^REALTIME_ADDRESS_DAILY_MB needs CLIENT_ADDRESS_HEADER: what is sent is counted by address$/,
      ],
      [
        "an address's day as large as everyone's",
        { ...HEADER, REALTIME_ADDRESS_DAILY_MB: "300", REALTIME_DAILY_MB: "300" },
        /^REALTIME_ADDRESS_DAILY_MB must be below REALTIME_DAILY_MB$/,
      ],
      [
        "no connections for an address",
        { ...HEADER, REALTIME_ADDRESS_MAX_CONNECTIONS: "0" },
        /^REALTIME_ADDRESS_MAX_CONNECTIONS must be a whole number, 1 or more$/,
      ],
      [
        "a malformed day",
        { REALTIME_DAILY_MB: "2GB" },
        /^REALTIME_DAILY_MB must be a whole number of MB, 1 or more$/,
      ],
    ])("refuse %s", (_, set, message) => {
      expect(() => usageLimits(set)).toThrow(message);
    });
  });

  it("names its log lines as the realtime server's unless told otherwise", () => {
    vi.stubEnv("LOG_LEVEL", "");
    vi.stubEnv("LOG_FORMAT", "");
    vi.stubEnv("OTEL_SERVICE_NAME", "");
    expect(appConfig.log()).toEqual({
      level: "info",
      format: "json",
      serviceName: "copypaste-realtime-node",
    });
  });
});
