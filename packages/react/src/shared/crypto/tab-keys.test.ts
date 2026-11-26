import { describe, expect, it } from "vitest";
import { newTabKeys, type TabKey, tabKeys } from "./tab-keys";

const tabKey = (salt: string): TabKey => ({
  key: {} as CryptoKey,
  salt,
  source: { kind: "passphrase", kdfIterations: 600_000 },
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

  it("forgets the key under the salt named, never a newer one", () => {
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
    const stop = keys.watch("a", () => seen.push(keys.held("a")?.salt ?? "none"));
    keys.watch("b", () => seen.push("b"));
    keys.hold("a", tabKey("first"));
    keys.forget("a", "older");
    keys.forget("a", "first");
    expect(seen).toEqual(["first", "none"]);

    stop();
    keys.hold("a", tabKey("second"));
    expect(seen).toEqual(["first", "none"]);
  });

  it("gives every caller in the tab the same keys", () => {
    const held = tabKey("shared");
    tabKeys().hold("shared-clip", held);
    expect(tabKeys().held("shared-clip")).toBe(held);
    tabKeys().forget("shared-clip", "shared");
  });
});
