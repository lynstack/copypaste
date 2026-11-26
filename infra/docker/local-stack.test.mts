import { publicJwkOf } from "@copypaste/protocol/settings";
import { describe, expect, it } from "vitest";
import { realtimeEnv, stableSchemaDump } from "./local-stack.mts";
import { newSecrets } from "./secrets.mts";

describe("realtimeEnv", () => {
  it("hands our realtime server the signing key's public half and the server secret alone", () => {
    const signingKey = newSecrets("standalone").REALTIME_SIGNING_KEY ?? "";
    const stack = {
      setup: "standalone" as const,
      adminDbUrl: "",
      s3: { endpoint: "", accessKeyId: "", secretAccessKey: "" },
      signingKey,
      supabase: null,
      appDbUrl: null,
    };
    expect(realtimeEnv(stack, { url: "ws://localhost:1", serverSecret: "server-secret" })).toEqual({
      REALTIME_PUBLIC_KEY: JSON.stringify(publicJwkOf(signingKey)),
      REALTIME_SERVER_SECRET: "server-secret",
    });
  });
});

describe("stableSchemaDump", () => {
  it("leaves out what differs between two dumps of one schema, and nothing else", () => {
    const dump = [
      "--",
      "\\restrict abc",
      "",
      "-- Dumped from database version 17.12",
      "-- Dumped by pg_dump version 17.12",
      "",
      "CREATE SCHEMA copypaste;",
      "\\unrestrict abc",
      "",
    ].join("\n");
    expect(stableSchemaDump(dump)).toBe("--\n\nCREATE SCHEMA copypaste;\n");
  });
});
