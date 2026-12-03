import { IDEMPOTENCY_KEY_TTL_HOURS } from "@copypaste/core/limits";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  longestResendWait,
  Outbox,
  RESEND_BASE_MS,
  RESEND_FOR_MS,
  RESEND_MAX_MS,
  sendUntilAnswered,
} from "./outbox.ts";
import { ApiError } from "../api/api-error.ts";

const lost = () => new ApiError(0, "offline");
const refused = () => new ApiError(409, "refused", { code: "settingChanged" });

beforeEach(() => {
  vi.useFakeTimers();
});

describe("sendUntilAnswered", () => {
  it.each([
    ["no answer came", lost],
    ["it timed out", () => new ApiError(408, "timedOut")],
    ["a server error", () => new ApiError(503, "refused")],
    ["rate limited", () => new ApiError(429, "refused")],
  ])("sends the same write again, under the same key, when %s", async (_case, fails) => {
    const keys: string[] = [];
    const send = vi.fn(async (key: string) => {
      keys.push(key);
      if (keys.length === 1) throw fails();
      return "answer";
    });
    const sending = sendUntilAnswered(send);
    await vi.advanceTimersByTimeAsync(longestResendWait(0));
    expect(await sending).toBe("answer");
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it("stops at an answer it can't read, which says the write landed", async () => {
    const send = vi.fn(async () => {
      throw new ApiError(200, "unreadable");
    });
    await expect(sendUntilAnswered(send)).rejects.toMatchObject({ status: 200 });
    expect(send).toHaveBeenCalledOnce();
  });

  it("stops going again once the server no longer keeps its key", async () => {
    const send = vi.fn(async () => {
      throw lost();
    });
    vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
    const sending = sendUntilAnswered(send, { forMs: 10 * RESEND_BASE_MS });
    const settled = expect(sending).rejects.toMatchObject({ status: 0 });
    // Sent at 0, then after waits of 1, 2, 4 and 8 bases: the last ends past 10 bases.
    await vi.advanceTimersByTimeAsync(
      longestResendWait(0) + longestResendWait(1) + longestResendWait(2) + longestResendWait(3),
    );
    await settled;
    expect(send).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["goes again once more", longestResendWait(0) + 1, 2],
    ["sends nothing more", longestResendWait(0), 1],
  ])(
    "%s when its first wait ends one step before, or at, its time",
    async (_case, forMs, sends) => {
      const send = vi.fn(async () => {
        throw lost();
      });
      vi.spyOn(Math, "random").mockReturnValue(1); // each wait its longest
      const sending = sendUntilAnswered(send, { forMs });
      const settled = expect(sending).rejects.toMatchObject({ status: 0 });
      await vi.advanceTimersByTimeAsync(longestResendWait(0) + longestResendWait(1));
      await settled;
      expect(send).toHaveBeenCalledTimes(sends);
    },
  );

  it("waits at most as long as the longest wait it names, which stops growing", async () => {
    const first = longestResendWait(0);
    expect([1, 2, 3].map(longestResendWait)).toEqual([2 * first, 4 * first, 8 * first]);
    expect(longestResendWait(100)).toBe(RESEND_MAX_MS);
    const send = vi.fn(async () => {
      throw lost();
    });
    vi.spyOn(Math, "random").mockReturnValue(1);
    const sending = sendUntilAnswered(send, { forMs: RESEND_FOR_MS });
    void sending.catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    for (const attempt of [0, 1, 2, 3, 4, 5, 6]) {
      await vi.advanceTimersByTimeAsync(longestResendWait(attempt) - 1);
      expect(send).toHaveBeenCalledTimes(attempt + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(send).toHaveBeenCalledTimes(attempt + 2);
    }
  });

  it("sends nothing more after waking past the key's time, asleep while it waited", async () => {
    const send = vi.fn(async () => {
      throw lost();
    });
    const sending = sendUntilAnswered(send);
    const settled = expect(sending).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(0);
    // The clock jumps as a device wakes; its timers fire late, once.
    vi.setSystemTime(Date.now() + RESEND_FOR_MS);
    await vi.advanceTimersByTimeAsync(longestResendWait(0));
    await settled;
    expect(send).toHaveBeenCalledOnce();
  });

  it("goes again for less time than the server keeps the key", () => {
    expect(RESEND_FOR_MS).toBeGreaterThan(0);
    expect(RESEND_FOR_MS).toBeLessThan(IDEMPOTENCY_KEY_TTL_HOURS * 3_600_000);
  });

  it("gives up at once when its signal aborted while the write was on its way", async () => {
    const controller = new AbortController();
    const send = vi.fn(async () => {
      controller.abort(new Error("cancelled"));
      throw lost();
    });
    await expect(sendUntilAnswered(send, { signal: controller.signal })).rejects.toThrow(
      "cancelled",
    );
    expect(send).toHaveBeenCalledOnce();
  });

  it("stops at a refusal, which can't land", async () => {
    const send = vi.fn(async () => {
      throw refused();
    });
    await expect(sendUntilAnswered(send)).rejects.toMatchObject({ code: "settingChanged" });
    expect(send).toHaveBeenCalledOnce();
  });

  it("stops at a failure that isn't the API's, which nothing says may land", async () => {
    const send = vi.fn(async () => {
      throw new TypeError("a bug");
    });
    await expect(sendUntilAnswered(send)).rejects.toThrow("a bug");
    expect(send).toHaveBeenCalledOnce();
  });

  it("gives up when its signal aborts as it starts waiting", async () => {
    const controller = new AbortController();
    const send = vi.fn(async () => {
      throw lost();
    });
    const sending = sendUntilAnswered(send, {
      signal: controller.signal,
      retrying: () => controller.abort(new Error("cancelled")),
    });
    await expect(sending).rejects.toThrow("cancelled");
    await vi.advanceTimersByTimeAsync(longestResendWait(0));
    expect(send).toHaveBeenCalledOnce();
  });

  it("waits at least as long as the server asks, and says when it waits, and after what", async () => {
    const busy = new ApiError(429, "refused", { retryAfterMs: 30_000 });
    const waits: [boolean, ApiError][] = [];
    let tries = 0;
    const sending = sendUntilAnswered(
      async () => {
        if (++tries === 1) throw busy;
        return "answer";
      },
      { retrying: (waiting, cause) => waits.push([waiting, cause]) },
    );
    await vi.advanceTimersByTimeAsync(29_000);
    expect(tries).toBe(1);
    expect(waits).toEqual([[true, busy]]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await sending).toBe("answer");
    expect(waits).toEqual([
      [true, busy],
      [false, busy],
    ]);
    expect(waits[0]?.[1]).toBe(busy);
  });

  it.each([
    ["while its first copy is on its way", false],
    ["while it waits to go again", true],
  ])("gives up when its signal aborts %s", async (_, waiting) => {
    const controller = new AbortController();
    const waits: boolean[] = [];
    const sending = sendUntilAnswered(
      async () => {
        throw lost();
      },
      { signal: controller.signal, retrying: (w) => void waits.push(w) },
    );
    const settled = expect(sending).rejects.toThrow("cancelled");
    if (waiting) await vi.advanceTimersByTimeAsync(0);
    controller.abort(new Error("cancelled"));
    await settled;
    expect(waits).toEqual(waiting ? [true] : []);
  });
});

describe("Outbox", () => {
  /** A write whose response the test gives, and how often it was sent. */
  function pendingWrite<T>() {
    let answer: (value: T) => void = () => {};
    let fail: (err: unknown) => void = () => {};
    const sent: string[] = [];
    const send = (key: string) => {
      sent.push(key);
      return new Promise<T>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      });
    };
    return { send, sent, answer: (v: T) => answer(v), fail: (e: unknown) => fail(e) };
  }

  it("sends a lane's writes one at a time, each built when its turn comes", async () => {
    const outbox = new Outbox<string>();
    const first = pendingWrite<string>();
    const second = pendingWrite<string>();
    const built: string[] = [];
    const a = outbox.send("lane", "a", () => (built.push("a"), first.send));
    const b = outbox.send("lane", "b", () => (built.push("b"), second.send));
    await vi.advanceTimersByTimeAsync(0);
    expect(built).toEqual(["a"]);
    first.answer("A");
    expect(await a).toBe("A");
    await vi.advanceTimersByTimeAsync(0);
    expect(built).toEqual(["a", "b"]);
    second.answer("B");
    expect(await b).toBe("B");
  });

  it("lets a lane go on after a refusal", async () => {
    const outbox = new Outbox<string>();
    const first = pendingWrite<string>();
    const a = outbox.send("lane", "a", () => first.send);
    const b = outbox.send("lane", "b", () => async () => "B");
    await vi.advanceTimersByTimeAsync(0);
    first.fail(refused());
    await expect(a).rejects.toMatchObject({ code: "settingChanged" });
    expect(await b).toBe("B");
  });

  it("forgets a write whose build throws, which nothing sent", async () => {
    const outbox = new Outbox<string>();
    const failing = outbox.send("lane", "a", () => {
      throw new Error("no key");
    });
    await expect(failing).rejects.toThrow("no key");
    expect(outbox.pending).toEqual([]);
  });

  it("tells no one who stopped listening", async () => {
    const outbox = new Outbox<string>();
    const told = vi.fn();
    outbox.subscribe(told)();
    await outbox.send("lane", "a", () => async () => "A");
    expect(told).not.toHaveBeenCalled();
  });

  it("doesn't hold one lane behind another", async () => {
    const outbox = new Outbox<string>();
    const stuck = pendingWrite<string>();
    void outbox.send("burn", "a", () => stuck.send);
    expect(await outbox.send("expiry", "b", () => async () => "B")).toBe("B");
  });

  it("lists each write from when it is queued until it is answered, and tells each change", async () => {
    const outbox = new Outbox<string>();
    const told: unknown[] = [];
    outbox.subscribe(() => told.push(outbox.pending));
    const first = pendingWrite<string>();
    const a = outbox.send("lane", "a", () => first.send);
    const entry = (sent: boolean, retrying: boolean, answerLost: boolean) => ({
      tag: "a",
      sent,
      retrying,
      answerLost,
    });
    expect(outbox.pending).toEqual([entry(false, false, false)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(outbox.pending).toEqual([entry(true, false, false)]);
    first.fail(lost());
    await vi.advanceTimersByTimeAsync(0);
    expect(outbox.pending).toEqual([entry(true, true, true)]);
    await vi.advanceTimersByTimeAsync(longestResendWait(0));
    expect(first.sent).toHaveLength(2);
    // Retried: no longer waiting, though an attempt's response was lost.
    expect(outbox.pending).toEqual([entry(true, false, true)]);
    first.answer("A");
    await a;
    expect(outbox.pending).toEqual([]);
    expect(told).toEqual([
      [entry(false, false, false)],
      [entry(true, false, false)],
      [entry(true, true, true)],
      [entry(true, false, true)],
      [],
    ]);
  });
});
