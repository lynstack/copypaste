import { DEFAULT_SITE_LIMITS, type SiteLimits } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { describe, expect, it, vi } from "vitest";
import { createSiteLimitsRecord, SITE_LIMITS_RETRY_MS } from "./site-limits";

/** A server the record asks: each ask waits until the test responds to or fails it. */
function server() {
  const asks: {
    fresh: boolean;
    answer: (limits: SiteLimits) => void;
    fail: () => void;
  }[] = [];
  const record = createSiteLimitsRecord(
    ({ fresh }) =>
      new Promise<SiteLimits>((resolve, reject) => {
        asks.push({ fresh, answer: resolve, fail: () => reject(new Error("offline")) });
      }),
  );
  return { record, asks };
}

describe("the tab's record of the site's limits", () => {
  it("holds none until the server tells them, then tells each listener", async () => {
    const { record, asks } = server();
    const told = vi.fn();
    record.subscribe(told);
    expect(record.get()).toBeNull();
    expect(asks.map((ask) => ask.fresh)).toEqual([false]);
    asks[0]?.answer(TEST_SITE_LIMITS);
    await vi.waitFor(() => expect(record.get()).toEqual(TEST_SITE_LIMITS));
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("shares an ask on its way, and asks past it when fresh", async () => {
    const { record, asks } = server();
    const first = record.load();
    expect(record.load()).toBe(first);
    void record.load({ fresh: true });
    expect(asks.map((ask) => ask.fresh)).toEqual([false, true]);
  });

  it("asks again, fresh, after a refusal over a limit, and after no other", async () => {
    const { record, asks } = server();
    record.refusedWith("notFound");
    expect(asks).toEqual([]);
    for (const code of ["tooLarge", "fileTooLarge", "filesFull", "lifetimeNotOffered"] as const) {
      record.refusedWith(code);
    }
    expect(asks.map((ask) => ask.fresh)).toEqual([true, true, true, true]);
  });

  it("records the newest limits told", async () => {
    const { record, asks } = server();
    void record.load();
    asks[0]?.answer(DEFAULT_SITE_LIMITS);
    await vi.waitFor(() => expect(record.get()).toEqual(DEFAULT_SITE_LIMITS));
    void record.load({ fresh: true });
    asks[1]?.answer(TEST_SITE_LIMITS);
    await vi.waitFor(() => expect(record.get()).toEqual(TEST_SITE_LIMITS));
  });

  it("asks again after a failure while a page waits, and stops once none does", async () => {
    vi.useFakeTimers();
    const { record, asks } = server();
    const stop = record.subscribe(() => {});
    asks[0]?.fail();
    await vi.advanceTimersByTimeAsync(SITE_LIMITS_RETRY_MS - 1);
    expect(asks).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(asks).toHaveLength(2);
    asks[1]?.fail();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(SITE_LIMITS_RETRY_MS);
    expect(asks).toHaveLength(2);
    expect(record.get()).toBeNull();
  });

  it("rejects a load that failed, recording nothing", async () => {
    const { record, asks } = server();
    const loading = record.load();
    asks[0]?.fail();
    await expect(loading).rejects.toThrow("offline");
    expect(record.get()).toBeNull();
  });
});

describe("asking again", () => {
  it("waits one retry however many asks failed meanwhile", async () => {
    vi.useFakeTimers();
    const { record, asks } = server();
    record.subscribe(() => {});
    void record.load({ fresh: true }).catch(() => {});
    asks[0]?.fail();
    asks[1]?.fail();
    await vi.advanceTimersByTimeAsync(SITE_LIMITS_RETRY_MS);
    expect(asks).toHaveLength(3);
  });

  it("asks nothing more once forgotten, its retry with it", async () => {
    vi.useFakeTimers();
    const { record, asks } = server();
    record.subscribe(() => {});
    asks[0]?.fail();
    await vi.advanceTimersByTimeAsync(0);
    record.forget();
    await vi.advanceTimersByTimeAsync(SITE_LIMITS_RETRY_MS);
    expect(asks).toHaveLength(1);
  });
});

describe("asking after a refusal", () => {
  it("lets a failed ask go, holding the limits it had", async () => {
    const { record, asks } = server();
    void record.load();
    asks[0]?.answer(TEST_SITE_LIMITS);
    await vi.waitFor(() => expect(record.get()).toEqual(TEST_SITE_LIMITS));
    record.refusedWith("filesFull");
    asks[1]?.fail();
    await Promise.resolve();
    expect(record.get()).toEqual(TEST_SITE_LIMITS);
  });
});

describe("prefetching", () => {
  it("asks only while the record holds no limits and none are on their way", async () => {
    const { record, asks } = server();
    record.prefetch();
    record.prefetch();
    expect(asks).toHaveLength(1);
    asks[0]?.fail();
    await vi.waitFor(() => {
      record.prefetch();
      expect(asks).toHaveLength(2);
    });
    asks[1]?.answer(TEST_SITE_LIMITS);
    await vi.waitFor(() => expect(record.get()).toEqual(TEST_SITE_LIMITS));
    record.prefetch();
    expect(asks).toHaveLength(2);
  });
});

describe("forgetting the record", () => {
  it("holds none after, and records nothing an ask from before it brings", async () => {
    const { record, asks } = server();
    void record.load();
    asks[0]?.answer(TEST_SITE_LIMITS);
    await vi.waitFor(() => expect(record.get()).toEqual(TEST_SITE_LIMITS));
    void record.load({ fresh: true });
    record.forget();
    expect(record.get()).toBeNull();
    asks[1]?.answer(DEFAULT_SITE_LIMITS);
    await Promise.resolve();
    await Promise.resolve();
    expect(record.get()).toBeNull();
  });
});
