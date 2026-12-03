import { MAX_KEY_PROOFS } from "@copypaste/protocol/api";
import { describe, expect, it } from "vitest";
import { newTabKeys, type TabKey, tabKeys } from "./tab-keys";

const tabKey = (keyId: string): TabKey => ({
  key: {} as CryptoKey,
  keyId,
  root: new Uint8Array(),
  secrets: {} as CryptoKey,
  proof: "proof",
  opener: { kind: "passphrase", salt: "salt", keys: { unwrap: {} as CryptoKey, wrap: null } },
  slots: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  keptAt: 1,
});

describe("tab keys", () => {
  it("holds a clip's key, one per clip, in place of the one before", () => {
    const keys = newTabKeys();
    const first = tabKey("first");
    const second = tabKey("second");
    keys.hold("a", first);
    keys.hold("b", second);
    expect(keys.held("a")).toBe(first);
    expect(keys.held("b")).toBe(second);

    keys.hold("a", second);
    expect(keys.held("a")).toBe(second);
    expect(keys.held("none")).toBeNull();
  });

  it("forgets the key under the key id named, never a newer one", () => {
    const keys = newTabKeys();
    const newer = tabKey("newer");
    keys.hold("a", newer);
    keys.forget("a", "older");
    expect(keys.held("a")).toBe(newer);

    keys.forget("a", "newer");
    expect(keys.held("a")).toBeNull();
  });

  it("tells those watching a clip each time its key is held or forgotten, and no one else", () => {
    const keys = newTabKeys();
    const seen: string[] = [];
    const stop = keys.watch("a", () => seen.push(keys.held("a")?.keyId ?? "none"));
    keys.watch("b", () => seen.push("b"));
    keys.hold("a", tabKey("first"));
    keys.forget("a", "older");
    keys.forget("a", "first");
    expect(seen).toEqual(["first", "none"]);

    stop();
    keys.hold("a", tabKey("second"));
    expect(seen).toEqual(["first", "none"]);
  });

  it("proves the key held, then those on their way to the clip until each is answered", () => {
    const keys = newTabKeys();
    expect(keys.proven("a")).toEqual([]);
    keys.hold("a", { ...tabKey("held"), proof: "held-proof" });
    const first = { keyId: "first", proof: "first-proof" };
    const second = { keyId: "second", proof: "second-proof" };
    const firstAnswered = keys.sending("a", first);
    const secondAnswered = keys.sending("a", second);
    // Up to as many as a request carries: the held key's, then the oldest in flight.
    expect(MAX_KEY_PROOFS).toBe(2);
    expect(keys.proven("a")).toEqual([{ keyId: "held", proof: "held-proof" }, first]);
    expect(keys.proven("b")).toEqual([]);
    firstAnswered();
    expect(keys.proven("a")).toEqual([{ keyId: "held", proof: "held-proof" }, second]);
    secondAnswered();
    expect(keys.proven("a")).toEqual([{ keyId: "held", proof: "held-proof" }]);
  });

  it("proves a key on its way that the tab holds since once, as the one held", () => {
    const keys = newTabKeys();
    const answered = keys.sending("a", { keyId: "new", proof: "new-proof" });
    expect(keys.proven("a")).toEqual([{ keyId: "new", proof: "new-proof" }]);
    keys.hold("a", { ...tabKey("new"), proof: "new-proof" });
    expect(keys.proven("a")).toEqual([{ keyId: "new", proof: "new-proof" }]);
    answered();
    expect(keys.proven("a")).toEqual([{ keyId: "new", proof: "new-proof" }]);
  });

  it("gives every caller in the tab the same keys", () => {
    const held = tabKey("shared");
    tabKeys().hold("shared-clip", held);
    expect(tabKeys().held("shared-clip")).toBe(held);
    tabKeys().forget("shared-clip", "shared");
  });
});
