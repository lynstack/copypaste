import { describe, expect, it } from "vitest";
import { sendingCap } from "./sending-cap";

describe("sendingCap", () => {
  it("lets `perSecond` through in any second, and counts only what it let through", () => {
    let now = 0;
    const may = sendingCap(2, () => now);
    expect([may(), may(), may()]).toEqual([true, true, false]);
    now = 999;
    expect(may()).toBe(false);
    now = 1_000;
    expect([may(), may(), may()]).toEqual([true, true, false]);
  });

  it("frees each slot a second after the message that took it", () => {
    let now = 0;
    const may = sendingCap(2, () => now);
    may();
    now = 500;
    may();
    now = 1_000;
    expect([may(), may()]).toEqual([true, false]);
    now = 1_500;
    expect(may()).toBe(true);
  });
});
