import { beforeEach, describe, expect, it, vi } from "vitest";
import * as SharedCrypto from "#/shared/crypto";
import { fakeCrypto } from "./fake-crypto";
import { resetWorld, world } from "./fake-world";

beforeEach(resetWorld);

// The real store tells this browser's other tabs of every key it keeps or forgets
// (`key-store.test.ts`, "tells the other tabs"): the fake's tabs hear the same.
describe("the fake key store", () => {
  const stored = (salt: string): SharedCrypto.StoredKey => ({
    key: {} as CryptoKey,
    salt,
    createdAt: null,
    keptAt: 0,
    until: Number.MAX_SAFE_INTEGER,
  });

  it.each([
    ["keeping a key", (c: typeof SharedCrypto) => c.storeKey("my-clip", stored("salt"))],
    ["forgetting it by its salt", (c: typeof SharedCrypto) => c.forgetStoredKey("my-clip", "salt")],
    [
      "forgetting it by a test",
      (c: typeof SharedCrypto) => c.forgetStoredKeyIf("my-clip", () => true),
    ],
  ])("tells every tab on %s", async (_case, change) => {
    const crypto = fakeCrypto(SharedCrypto);
    world.storedKeys.set("my-clip", stored("salt"));
    const heard = vi.fn();
    crypto.watchStoredKey("my-clip", heard);
    await change(crypto);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("forgets the key its test drops, and keeps one it spares", async () => {
    const crypto = fakeCrypto(SharedCrypto);
    world.storedKeys.set("my-clip", stored("salt"));
    await crypto.forgetStoredKeyIf("my-clip", () => false);
    expect(world.storedKeys.has("my-clip")).toBe(true);
    await crypto.forgetStoredKeyIf("my-clip", (kept) => kept.salt === "salt");
    expect(world.storedKeys.has("my-clip")).toBe(false);
  });
});
