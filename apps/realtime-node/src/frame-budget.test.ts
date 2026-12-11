import { FRAME_BUDGET } from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import { createFrameBudget } from "./frame-budget.ts";

const { frames, bytes } = FRAME_BUDGET;
/** How long the budget takes to fill one frame again, in ms. */
const ONE_FRAME_MS = 1000 / frames.perSecond;

/** A budget on a clock the test moves, with `count` frames of no bytes already taken. */
function setup(count = 0) {
  let now = 1_800_000_000_000;
  const budget = createFrameBudget(() => now);
  for (let i = 0; i < count; i++) budget.take(0);
  return { budget, pass: (ms: number) => (now += ms) };
}

describe("a connection's frame budget", () => {
  it("takes a burst of frames at once, and not one more", () => {
    const { budget } = setup(frames.burst - 1);
    expect(budget.take(0)).toBe(true);
    expect(budget.take(0)).toBe(false);
  });

  it("fills one frame again each 1/perSecond of a second, no sooner", () => {
    const { budget, pass } = setup(frames.burst);
    pass(ONE_FRAME_MS - 1);
    expect(budget.take(0)).toBe(false);
    pass(1);
    expect(budget.take(0)).toBe(true);
    expect(budget.take(0)).toBe(false);
  });

  it("never holds more frames than a burst, however long it waits", () => {
    const { budget, pass } = setup(frames.burst);
    pass(3_600_000);
    for (let i = 0; i < frames.burst; i++) expect(budget.take(0), `frame ${i}`).toBe(true);
    expect(budget.take(0)).toBe(false);
  });

  it("takes a burst of bytes, and not one more", () => {
    const { budget } = setup();
    expect(budget.take(bytes.burst - 1)).toBe(true);
    expect(budget.take(2)).toBe(false);
    expect(budget.take(1)).toBe(true);
    expect(budget.take(1)).toBe(false);
  });

  it("fills its bytes again at perSecond, up to a burst", () => {
    const { budget, pass } = setup();
    expect(budget.take(bytes.burst)).toBe(true);
    pass(1000);
    expect(budget.take(bytes.perSecond + 1)).toBe(false);
    expect(budget.take(bytes.perSecond)).toBe(true);
    pass(3_600_000);
    expect(budget.take(bytes.burst + 1)).toBe(false);
    expect(budget.take(bytes.burst)).toBe(true);
  });

  it("takes nothing for a frame it refuses", () => {
    const { budget } = setup(frames.burst - 1);
    // Refused for its bytes: the last frame of the burst is still there.
    expect(budget.take(bytes.burst + 1)).toBe(false);
    expect(budget.take(bytes.burst)).toBe(true);
  });

  it("fills nothing while the clock goes back, and again from where it went back to", () => {
    const { budget, pass } = setup(frames.burst);
    pass(-10 * ONE_FRAME_MS);
    expect(budget.take(0)).toBe(false);
    pass(ONE_FRAME_MS);
    expect(budget.take(0)).toBe(true);
  });
});
