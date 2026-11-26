import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { singleFlight } from "./single-flight";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

describe("singleFlight", () => {
  it("collapses calls made during a run into one trailing run", async () => {
    const gates = [deferred(), deferred()];
    let runs = 0;
    const run = singleFlight(() => defined(gates[runs++]).promise);

    const first = run();
    const second = run();
    const third = run();
    expect(runs).toBe(1);
    expect(second).toBe(third);

    defined(gates[0]).resolve();
    await first;
    await Promise.resolve();
    expect(runs).toBe(2);
    defined(gates[1]).resolve();
    await third;
    expect(runs).toBe(2);
  });

  it("starts fresh once idle", async () => {
    let runs = 0;
    const run = singleFlight(async () => {
      runs++;
    });
    await run();
    await run();
    expect(runs).toBe(2);
  });

  it("still runs the trailing call when the first one fails", async () => {
    let runs = 0;
    const run = singleFlight(async () => {
      runs++;
      if (runs === 1) throw new Error("boom");
    });
    const first = run();
    const second = run();
    await expect(first).rejects.toThrow("boom");
    await second;
    expect(runs).toBe(2);
  });
});
