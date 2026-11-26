import { publicJwkOf } from "@copypaste/protocol/settings";
import { describe, expect, it } from "vitest";
import { newSecrets } from "./secrets.mts";
import { derivedSettings } from "./selfhost-derived.mts";

describe("derivedSettings", () => {
  it("derives selfhost.yml's public key from the signing key selfhost.env holds", () => {
    const secrets = newSecrets("standalone");
    expect(derivedSettings(secrets)).toEqual({
      REALTIME_PUBLIC_KEY: JSON.stringify(publicJwkOf(secrets.REALTIME_SIGNING_KEY ?? "")),
    });
  });

  it("refuses a selfhost.env without a signing key", () => {
    expect(() => derivedSettings({})).toThrow(/^selfhost\.env lacks REALTIME_SIGNING_KEY$/);
  });
});
