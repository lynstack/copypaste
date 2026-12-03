import type { HeldKey } from "@copypaste/client/sealing";
import { describe, expect, it } from "vitest";
import { linkSecretOf } from "./key-source";

const SECRET = "AbC_-9xyzXYZ0123456789";
const keys = { unwrap: {} as CryptoKey, wrap: null };
const SALT = "c2FsdHNhbHRzYWx0c2FsdA==";

describe("linkSecretOf", () => {
  it.each([
    ["a link's key", { kind: "link", secret: SECRET, salt: SALT, keys } as const, SECRET],
    ["a passphrase's key", { kind: "passphrase", salt: SALT, keys } as const, null],
  ])("gives the secret of %s", (_case, opener, secret) => {
    expect(linkSecretOf({ opener } satisfies Pick<HeldKey, "opener">)).toBe(secret);
  });

  it("gives none for no key", () => {
    expect(linkSecretOf(null)).toBeNull();
  });
});
