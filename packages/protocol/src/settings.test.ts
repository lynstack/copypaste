import { generateKeyPairSync } from "node:crypto";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  CronSecret,
  RealtimeInternalUrl,
  RealtimeUrl,
  ServerSecret,
  PublicJwk,
  publicJwkOf,
  SigningJwk,
  TopicSecret,
} from "./settings.ts";

const messages = (schema: v.GenericSchema<string, unknown>, value: string) =>
  v.safeParse(schema, value).issues?.map((issue) => issue.message);

describe("SigningJwk", () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" });

  it("reads a P-256 private JWK with a kid", () => {
    const value = JSON.stringify({ ...jwk, kid: "k" });
    expect(v.parse(SigningJwk, value)).toMatchObject({ kty: "EC", crv: "P-256", kid: "k" });
  });

  it.each([
    ["text that isn't JSON", "not json"],
    ["a key without a kid", JSON.stringify(jwk)],
    ["a public key", JSON.stringify({ ...jwk, kid: "k", d: undefined })],
  ])("refuses %s", (_, value) => {
    expect(new Set(messages(SigningJwk, value))).toEqual(
      new Set(["must be a P-256 private JWK with a kid"]),
    );
  });
});

describe("PublicJwk", () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...privateKey.export({ format: "jwk" }), kid: "k" };
  const publicJwk = () => publicJwkOf(JSON.stringify(jwk));

  it("reads the public half of a signing key, as publicJwkOf gives it", () => {
    expect(v.parse(PublicJwk, JSON.stringify(publicJwk()))).toEqual({
      kty: "EC",
      crv: "P-256",
      x: jwk.x,
      y: jwk.y,
      kid: "k",
    });
  });

  it.each([
    ["text that isn't JSON", "not json"],
    ["the private key", JSON.stringify(jwk)],
    ["a key on another curve", JSON.stringify({ ...publicJwk(), crv: "P-384" })],
    ["a key without x", JSON.stringify({ ...publicJwk(), x: undefined })],
    ["a key without y", JSON.stringify({ ...publicJwk(), y: undefined })],
  ])("refuses %s", (_, value) => {
    expect(new Set(messages(PublicJwk, value))).toEqual(
      new Set(['must be a P-256 public JWK, without "d"']),
    );
  });
});

describe("publicJwkOf", () => {
  it("refuses what isn't a signing key, rather than give a key from it", () => {
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const key = JSON.stringify({ ...publicKey.export({ format: "jwk" }), kid: "k" });
    expect(() => publicJwkOf(key)).toThrow("must be a P-256 private JWK with a kid");
  });
});

describe.each([
  ["ServerSecret", ServerSecret],
  ["TopicSecret", TopicSecret],
  ["CronSecret", CronSecret],
])("%s", (_, schema) => {
  it("reads a secret of at least 32 characters, and refuses a shorter one", () => {
    expect(v.parse(schema, "s".repeat(32))).toBe("s".repeat(32));
    expect(messages(schema, "s".repeat(31))).toEqual(["must be at least 32 characters"]);
  });
});

describe("RealtimeUrl", () => {
  it.each(["wss://realtime.example.com", "ws://localhost:27101"])("reads %s", (url) => {
    expect(v.parse(RealtimeUrl, url)).toBe(url);
  });

  it.each(["https://realtime.example.com", "wss://realtime.example.com/path", "realtime"])(
    "refuses %s",
    (url) => {
      expect(messages(RealtimeUrl, url)).toEqual([
        "must be a ws:// or wss:// origin, e.g. wss://realtime.example.com",
      ]);
    },
  );
});

describe("RealtimeInternalUrl", () => {
  it.each(["http://realtime:27101", "https://realtime.internal.example"])("reads %s", (url) => {
    expect(v.parse(RealtimeInternalUrl, url)).toBe(url);
  });

  it.each([
    "ws://realtime:27101",
    "http://realtime:27101/",
    "http://realtime:27101/path",
    "realtime",
  ])("refuses %s", (url) => {
    expect(messages(RealtimeInternalUrl, url)).toEqual([
      "must be an http:// or https:// origin, e.g. http://realtime:27101",
    ]);
  });
});
