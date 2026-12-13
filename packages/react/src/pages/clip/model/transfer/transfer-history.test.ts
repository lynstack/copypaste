// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { clipStorageKey } from "#/shared/lib";
import {
  loadHistory,
  MAX_HISTORY,
  saveHistory,
  watchHistory,
  type HistoryClip,
  type HistoryItem,
} from "./transfer-history";

const item = (id: string, role: HistoryItem["role"] = "sending"): HistoryItem => ({
  id,
  role,
  name: "film.mp4",
  size: 3,
  peer: "Safari · iPhone",
  at: 1,
  outcome: "done",
});
const plain: HistoryClip = {
  slug: "name",
  createdAt: "2025-12-01T00:00:00.000Z",
  until: null,
  encrypted: false,
  key: null,
};
const UNTIL = Date.parse("2026-01-01T00:00:00.000Z");
const stored = () => localStorage.getItem(clipStorageKey("transfers", "name"));
const newKey = () =>
  crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

afterEach(() => localStorage.clear());

describe("the transfers' history", () => {
  it("keeps a clip's history under a key that names no clip, the newest MAX_HISTORY", async () => {
    const items = Array.from({ length: MAX_HISTORY + 2 }, (_, i) =>
      item(`t-${i}`, i % 2 === 0 ? "sending" : "receiving"),
    );
    expect(await saveHistory(plain, items)).toBe(true);
    expect(localStorage.length).toBe(1);
    expect(localStorage.key(0)).not.toContain("name");
    expect(await loadHistory(plain)).toEqual(items.slice(2));
    expect(await saveHistory(plain, [])).toBe(true);
    expect(stored()).toBeNull();
  });

  it("seals an encrypted clip's under its key, which alone opens it", async () => {
    const key = { keyId: "k1", key: await newKey() };
    const sealed = { ...plain, encrypted: true, key };
    await saveHistory(sealed, [item("t-1")]);
    expect(stored()).not.toContain("film");
    expect(await loadHistory(sealed)).toEqual([item("t-1")]);
    expect(await loadHistory({ ...sealed, key: { keyId: "k2", key: await newKey() } })).toEqual([]);
    // Kept for a tab that still holds k1.
    expect(await loadHistory(sealed)).toEqual([item("t-1")]);
    expect(await loadHistory({ ...sealed, key: { keyId: "k1", key: await newKey() } })).toEqual([]);
    expect(stored()).toBeNull();
  });

  it("binds what it seals to its clip, so it opens as no other clip's", async () => {
    const key = { keyId: "k1", key: await newKey() };
    await saveHistory({ ...plain, encrypted: true, key }, [item("t-1")]);
    const moved = { ...JSON.parse(stored() ?? ""), clip: "2025-12-02T00:00:00.000Z" };
    localStorage.setItem(clipStorageKey("transfers", "name"), JSON.stringify(moved));
    const later = { ...plain, createdAt: "2025-12-02T00:00:00.000Z", encrypted: true, key };
    expect(await loadHistory(later)).toEqual([]);
  });

  it("neither keeps nor reads an encrypted clip's without its key, keeping what is sealed", async () => {
    const key = { keyId: "k1", key: await newKey() };
    await saveHistory({ ...plain, encrypted: true, key }, [item("t-1")]);
    const locked = { ...plain, encrypted: true };
    await saveHistory(locked, [item("t-2")]);
    expect(await loadHistory(locked)).toEqual([]);
    expect(await loadHistory({ ...locked, key })).toEqual([item("t-1")]);
  });

  it("keeps the history until it goes", async () => {
    await saveHistory({ ...plain, until: UNTIL }, [item("t-1")]);
    expect(await loadHistory(plain, UNTIL - 1)).toEqual([item("t-1")]);
  });

  it.each([
    ["an older clip under the name", { ...plain, createdAt: "2025-12-02T00:00:00.000Z" }, 1],
    ["at the time it goes", plain, UNTIL],
  ])("drops the history of %s", async (_, asked, now) => {
    await saveHistory({ ...plain, until: UNTIL }, [item("t-1")]);
    expect(await loadHistory(asked, now)).toEqual([]);
    expect(stored()).toBeNull();
  });

  it("neither removes nor writes over a newer clip's history for an older one's tab", async () => {
    const newer = { ...plain, createdAt: "2025-12-02T00:00:00.000Z" };
    await saveHistory(newer, [item("newer")]);
    expect(await loadHistory(plain)).toEqual([]);
    expect(await saveHistory(plain, [item("older")])).toBe(false);
    expect(await saveHistory(plain, [])).toBe(false);
    expect(await loadHistory(newer)).toEqual([item("newer")]);
    expect(await saveHistory(newer, [])).toBe(true);
    expect(stored()).toBeNull();
  });

  it("writes over no newer clip's history kept while it sealed an older one's", async () => {
    const key = { keyId: "k1", key: await newKey() };
    const newer = { ...plain, createdAt: "2025-12-02T00:00:00.000Z" };
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const sealing = vi.spyOn(crypto.subtle, "encrypt").mockImplementation(async (...args) => {
      // Another tab, on the newer clip, keeps its history meanwhile.
      await saveHistory(newer, [item("newer")]);
      return encrypt(...args);
    });
    onTestFinished(() => sealing.mockRestore());
    expect(await saveHistory({ ...plain, encrypted: true, key }, [item("older")])).toBe(false);
    expect(await loadHistory(newer)).toEqual([item("newer")]);
  });

  it("says what it couldn't keep", async () => {
    expect(await saveHistory({ ...plain, encrypted: true }, [item("t-1")])).toBe(false);
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Full", "QuotaExceededError");
    });
    onTestFinished(() => setItem.mockRestore());
    expect(await saveHistory(plain, [item("t-1")])).toBe(false);
  });

  it("removes the history of every clip that went, whatever name is opened", async () => {
    const other = { ...plain, slug: "other" };
    await saveHistory({ ...other, until: UNTIL }, [item("t-1")]);
    await saveHistory({ ...plain, slug: "lasting", until: UNTIL + 1 }, [item("t-2")]);
    await saveHistory({ ...plain, slug: "unknown" }, [item("t-3")]);
    localStorage.setItem(clipStorageKey("transfers", "broken"), "{");
    localStorage.setItem("unrelated", "{");
    await loadHistory(plain, UNTIL);
    expect(localStorage.getItem(clipStorageKey("transfers", "other"))).toBeNull();
    expect(localStorage.getItem(clipStorageKey("transfers", "broken"))).toBeNull();
    expect(await loadHistory({ ...plain, slug: "lasting" }, UNTIL)).toEqual([item("t-2")]);
    expect(await loadHistory({ ...plain, slug: "unknown" }, UNTIL)).toEqual([item("t-3")]);
    expect(localStorage.getItem("unrelated")).toBe("{");
  });

  it("tells each change another tab makes to the clip's history, until stopped", () => {
    let changes = 0;
    const stop = watchHistory("name", () => changes++);
    const fired = (key: string | null) => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
      return changes;
    };
    expect(fired(clipStorageKey("transfers", "other"))).toBe(0);
    expect(fired(clipStorageKey("transfers", "name"))).toBe(1);
    // All of storage was cleared.
    expect(fired(null)).toBe(2);
    stop();
    expect(fired(clipStorageKey("transfers", "name"))).toBe(2);
  });

  it("reads none from what isn't a history, and keeps none of an empty one", async () => {
    localStorage.setItem(clipStorageKey("transfers", "name"), "{");
    expect(await loadHistory(plain)).toEqual([]);
    await saveHistory(plain, [item("t-1")]);
    await saveHistory(plain, []);
    expect(stored()).toBeNull();
  });
});
