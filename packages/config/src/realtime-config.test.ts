import { generateKeyPairSync } from "node:crypto";
import { publicJwkOf } from "@copypaste/protocol/settings";
import { DEFAULT_REALTIME_PORT } from "@copypaste/protocol/wire";
import { describe, expect, it, vi } from "vitest";
import { defineRealtimeConfig } from "./realtime-config.ts";
import { env } from "./source.ts";

const appConfig = defineRealtimeConfig({
  port: env("PORT"),
  publicKey: env("REALTIME_PUBLIC_KEY"),
  serverSecret: env("REALTIME_SERVER_SECRET"),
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
    for (const port of ["http", "65536", "99999"]) {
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
