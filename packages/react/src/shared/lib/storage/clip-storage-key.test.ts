import { describe, expect, it } from "vitest";
import { clipStorageKey } from "./clip-storage-key";

describe("clipStorageKey", () => {
  it("names a clip by a hash, never by its name", () => {
    const key = clipStorageKey("owner", "my-secret-clip");
    expect(key).toMatch(/^copypaste:owner:[0-9a-z]+$/);
    expect(key).not.toContain("my-secret-clip");
    expect(clipStorageKey("owner", "my-secret-clip")).toBe(key);
    expect(clipStorageKey("owner", "other")).not.toBe(key);
    expect(clipStorageKey("view", "my-secret-clip")).not.toBe(key);
  });

  it("pins the key format, which a released page's stored data is found under", () => {
    // Once released, changing it orphans every owner token, draft, view and remembered key stored.
    expect(clipStorageKey("owner", "my-secret-clip")).toBe("copypaste:owner:87ib1lelpu");
  });
});
