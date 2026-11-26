import { describe, expect, it } from "vitest";
import { serialQueue } from "./serial-queue";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("serialQueue", () => {
  it("starts each task only once the one before has settled", async () => {
    const run = serialQueue();
    const gate = deferred();
    const order: string[] = [];
    const first = run(async () => {
      order.push("first started");
      await gate.promise;
      order.push("first done");
      return 1;
    });
    const second = run(async () => {
      order.push("second started");
      return 2;
    });
    await Promise.resolve();
    expect(order).toEqual(["first started"]);
    gate.resolve();
    expect(await first).toBe(1);
    expect(await second).toBe(2);
    expect(order).toEqual(["first started", "first done", "second started"]);
  });

  it("runs the next task after one fails, and reports the failure to its caller", async () => {
    const run = serialQueue();
    const failed = run(() => Promise.reject(new Error("boom")));
    const next = run(async () => "ran");
    await expect(failed).rejects.toThrow("boom");
    expect(await next).toBe("ran");
  });
});
