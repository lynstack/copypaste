import { describe, expect, it } from "vitest";
import { TabHistory } from "./tab-history";
import { MAX_HISTORY, type HistoryClip, type HistoryItem } from "./transfer-history";

const clip = (createdAt: string, extra: Partial<HistoryClip> = {}): HistoryClip => ({
  slug: "name",
  createdAt,
  until: 1000,
  encrypted: false,
  key: null,
  ...extra,
});
const item = (id: string): HistoryItem => ({
  id,
  role: "sending",
  name: `${id}.txt`,
  size: 1,
  peer: "x",
  at: 1,
  outcome: "done",
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A history over a store this browser's tabs share: what it keeps, its loads (each held until
 * the test answers it, after `hold`), and another tab's change of it (`otherTab`).
 */
function history() {
  const store = {
    kept: [] as HistoryItem[],
    until: null as number | null,
    cleared: 0,
    /** Storage refuses every save, as when full or unavailable. */
    full: false,
    /** Each change of what is kept rejects. */
    broken: false,
    watching: 0,
  };
  const waiting: ((items: HistoryItem[]) => void)[] = [];
  const loaded: HistoryClip[] = [];
  let held = 0;
  let changes = 0;
  let otherTab = () => {};
  const load = (shown: HistoryClip): Promise<HistoryItem[]> => {
    loaded.push(shown);
    if (held === 0) return Promise.resolve([...store.kept]);
    held--;
    return new Promise((resolve) => waiting.push(resolve));
  };
  const past = new TabHistory(
    {
      load,
      update: async (shown, change) => {
        if (store.broken) throw new Error("Storage broke");
        const items = change(await load(shown));
        if (items === null || store.full) return false;
        if (items.length === 0) store.cleared++;
        else if (shown.until === null) return false;
        store.kept = [...items];
        store.until = shown.until;
        return true;
      },
      watch: (_, changed) => {
        store.watching++;
        otherTab = changed;
        return () => {
          store.watching--;
          otherTab = () => {};
        };
      },
    },
    () => changes++,
  );
  return {
    past,
    store,
    loaded,
    hold: (loads = 1) => void (held += loads),
    /** Answers the `i`th load held with `items`, then lets the history take them. */
    answer: async (i: number, items: HistoryItem[]) => {
      waiting[i]?.(items);
      await settled();
    },
    otherTab: () => otherTab(),
    changes: () => changes,
  };
}

describe("TabHistory", () => {
  it("keeps a transfer that ends while the history loads with what it loads, not over it", async () => {
    const { past, store, hold, answer } = history();
    hold();
    void past.showing(clip("c1"));
    store.kept = [item("old")];
    past.record(item("new"), "c1");
    expect(past.list).toEqual([item("new")]);
    await settled();
    expect(store.kept).toEqual([item("old"), item("new")]);
    await answer(0, [item("old")]);
    expect(past.list).toEqual([item("old"), item("new")]);
  });

  it("records only a transfer of the clip shown, never one of the clip before it", async () => {
    const { past, store } = history();
    await past.showing(clip("c2"));
    past.record(item("of c1"), "c1");
    await settled();
    expect([past.list, store.kept]).toEqual([[], []]);
  });

  it("adds what it records to what another tab kept meanwhile, and loads again as it changes", async () => {
    const { past, store, otherTab } = history();
    await past.showing(clip("c1"));
    store.kept = [item("theirs")];
    past.record(item("mine"), "c1");
    await settled();
    expect(store.kept).toEqual([item("theirs"), item("mine")]);
    // Another tab cleared it.
    store.kept = [];
    otherTab();
    await settled();
    expect(past.list).toEqual([]);
  });

  it("keeps showing what it recorded and hasn't kept yet, as another tab changes the history", async () => {
    const { past, store, hold, answer, otherTab } = history();
    await past.showing(clip("c1"));
    hold();
    past.record(item("mine"), "c1");
    await settled();
    store.kept = [item("theirs")];
    otherTab();
    await settled();
    expect(past.list).toEqual([item("theirs"), item("mine")]);
    await answer(0, [item("theirs")]);
    expect(store.kept).toEqual([item("theirs"), item("mine")]);
  });

  it("keeps showing what storage couldn't keep, in this tab alone, until cleared", async () => {
    const { past, store, otherTab } = history();
    await past.showing(clip("c1"));
    store.full = true;
    past.record(item("a"), "c1");
    await settled();
    expect([past.list, store.kept]).toEqual([[item("a")], []]);
    past.clear();
    otherTab();
    await settled();
    expect(past.list).toEqual([]);
  });

  it("keeps a transfer once it knows when the history goes, not before", async () => {
    const { past, store } = history();
    await past.showing(clip("c1", { until: null }));
    past.record(item("a"), "c1");
    await settled();
    expect([past.list, store.kept]).toEqual([[item("a")], []]);
    await past.showing(clip("c1", { until: 5000 }));
    await settled();
    expect(store).toMatchObject({ kept: [item("a")], until: 5000 });
  });

  it("keeps on writing after a write that failed, which leaves its transfer in this tab", async () => {
    const { past, store } = history();
    await past.showing(clip("c1"));
    store.broken = true;
    past.record(item("a"), "c1");
    await settled();
    store.broken = false;
    past.record(item("b"), "c1");
    await settled();
    expect([past.list, store.kept]).toEqual([
      [item("a"), item("b")],
      [item("a"), item("b")],
    ]);
  });

  it("removes nothing when the clip's end moves and it has nothing to keep", async () => {
    const { past, store } = history();
    await past.showing(clip("c1"));
    await past.showing(clip("c1", { until: 5000 }));
    await settled();
    expect([store.kept, store.cleared, store.until]).toEqual([[], 0, null]);
  });

  it("follows another tab's changes only while a page shows the clip", async () => {
    const { past, store, otherTab } = history();
    await past.showing(clip("c1"));
    await past.showing(clip("c1"));
    expect(store.watching).toBe(1);
    past.hidden();
    store.kept = [item("theirs")];
    otherTab();
    await settled();
    expect([store.watching, past.list]).toEqual([0, []]);
    await past.showing(clip("c1"));
    expect([store.watching, past.list]).toEqual([1, [item("theirs")]]);
  });

  it("takes the load of the clip shown last, whichever answers first", async () => {
    const { past, hold, answer } = history();
    hold(2);
    void past.showing(clip("c1"));
    void past.showing(clip("c2"));
    await answer(1, [item("c2's")]);
    await answer(0, [item("c1's")]);
    expect(past.list).toEqual([item("c2's")]);
  });

  it("brings nothing back that was cleared while it loaded, or while a transfer was kept", async () => {
    const { past, store, hold, answer } = history();
    hold();
    void past.showing(clip("c1"));
    past.clear();
    await answer(0, [item("old")]);
    expect(past.list).toEqual([]);
    past.record(item("a"), "c1");
    past.clear();
    await settled();
    expect([past.list, store.kept, store.cleared]).toEqual([[], [], 2]);
  });

  it("keeps the history again until its clip's new end", async () => {
    const { past, store, loaded } = history();
    await past.showing(clip("c1"));
    past.record(item("a"), "c1");
    await settled();
    await past.showing(clip("c1", { until: 5000 }));
    await settled();
    expect(store).toMatchObject({ kept: [item("a")], until: 5000 });
    // As it showed; as the transfer was kept, and once kept; as its new end was kept.
    expect(loaded.map((l) => l.until)).toEqual([1000, 1000, 1000, 5000]);
  });

  it("keeps nothing new when the clip shown again ends when it did", async () => {
    const { past, store, loaded } = history();
    await past.showing(clip("c1"));
    await past.showing(clip("c1"));
    await settled();
    expect([loaded, store.kept]).toEqual([[clip("c1")], []]);
  });

  it("loads again for another key, or once the clip is locked or unlocked", async () => {
    const { past, loaded } = history();
    const key = { keyId: "k", key: {} as CryptoKey };
    await past.showing(clip("c1", { encrypted: true, key }));
    await past.showing(clip("c1", { encrypted: true, key: null }));
    await past.showing(clip("c1", { encrypted: true, key: { ...key, keyId: "k2" } }));
    expect(loaded).toHaveLength(3);
  });

  it("shows the newest MAX_HISTORY, and each transfer once", async () => {
    const { past } = history();
    await past.showing(clip("c1"));
    for (let i = 0; i <= MAX_HISTORY; i++) past.record(item(`t-${i}`), "c1");
    past.record(item("t-0"), "c1");
    expect(past.list).toHaveLength(MAX_HISTORY);
    expect(past.list[0]).toEqual(item("t-1"));
  });

  it("records nothing, and clears nothing kept, before a clip is shown", () => {
    const { past, store, changes } = history();
    past.record(item("a"), "c1");
    past.clear();
    expect([past.list, store.cleared, changes()]).toEqual([[], 0, 1]);
  });

  it("tells each change: a load begun and done, a transfer recorded, the history cleared", async () => {
    const { past, changes } = history();
    const shown = past.showing(clip("c1"));
    expect(changes()).toBe(1);
    await shown;
    expect(changes()).toBe(2);
    past.record(item("a"), "c1");
    expect(changes()).toBe(3);
    past.clear();
    expect(changes()).toBe(4);
  });
});
