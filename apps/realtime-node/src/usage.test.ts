import { describe, expect, it, vi } from "vitest";
import { createUsage, networkOf, type UsageLimits } from "./usage.ts";

const NONE: UsageLimits = { addressConnections: null, addressDailyBytes: null, dailyBytes: null };
const A = "203.0.113.7";
const B = "203.0.113.8";
/** The last moment of a UTC day. */
const DAY_ENDS = Date.UTC(2026, 11, 12);

function usageOf(limits: Partial<UsageLimits>) {
  vi.useFakeTimers({ now: DAY_ENDS - 60_000 });
  return createUsage({ ...NONE, ...limits });
}

describe("networkOf", () => {
  it.each([
    ["an IPv4 address as itself", "203.0.113.7", "203.0.113.7"],
    ["an IPv6 address by its /64", "2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["another of the same /64 alike", "2001:DB8:1:2::9", "2001:db8:1:2::/64"],
    ["one of the next /64 apart", "2001:db8:1:3::9", "2001:db8:1:3::/64"],
    ["zeros left out of the network", "2001:db8::1", "2001:db8:0:0::/64"],
    ["zeros left out at the end", "2001:db8:1:2::", "2001:db8:1:2::/64"],
    ["zeros left out within the network", "2001::2:3:4:5:6:7", "2001:0:2:3::/64"],
    ["zeros left out at the start", "::1", "0:0:0:0::/64"],
    ["one ending as an IPv4 address", "64:ff9b::203.0.113.7", "64:ff9b:0:0::/64"],
  ])("counts %s", (_, address, network) => {
    expect(networkOf(address)).toBe(network);
  });
});

describe("createUsage", () => {
  it("holds a network to its connections, until one closes", () => {
    const usage = usageOf({ addressConnections: 2 });
    usage.open(A);
    expect(usage.limitMet(A)).toBeNull();
    const close = usage.open(A);
    expect(usage.limitMet(A)).toBe("addressFull");
    expect(usage.limitMet(B)).toBeNull();
    close();
    expect(usage.limitMet(A)).toBeNull();
    // The one left still counts.
    usage.open(A);
    expect(usage.limitMet(A)).toBe("addressFull");
  });

  it("says once that a network spent its day, and refuses it alone until the UTC day ends", () => {
    const usage = usageOf({ addressDailyBytes: 100 });
    expect(usage.spend(A, 99)).toBeNull();
    expect(usage.limitMet(A)).toBeNull();
    expect(usage.spend(A, 1)).toBe("addressSpent");
    expect(usage.spend(A, 1)).toBeNull();
    expect(usage.limitMet(A)).toBe("addressSpent");
    expect(usage.limitMet(B)).toBeNull();

    vi.setSystemTime(DAY_ENDS - 1);
    expect(usage.limitMet(A)).toBe("addressSpent");
    vi.setSystemTime(DAY_ENDS);
    expect(usage.limitMet(A)).toBeNull();
    expect(usage.spend(A, 99)).toBeNull();
  });

  it("says once that all together spent the day, and refuses every network until it ends", () => {
    const usage = usageOf({ dailyBytes: 100 });
    expect(usage.spend(A, 60)).toBeNull();
    expect(usage.spend(B, 40)).toBe("siteSpent");
    expect(usage.spend(A, 40)).toBeNull();
    expect(usage.limitMet("192.0.2.1")).toBe("siteSpent");
    expect(usage.spentToday()).toBe(140);

    vi.setSystemTime(DAY_ENDS);
    expect(usage.spentToday()).toBe(0);
    expect(usage.limitMet(A)).toBeNull();
  });

  it("tells what lasts longest, for the most people, where several limits are met", () => {
    const usage = usageOf({ addressConnections: 1, addressDailyBytes: 10, dailyBytes: 20 });
    usage.open(A);
    expect(usage.limitMet(A)).toBe("addressFull");
    usage.spend(A, 10);
    expect(usage.limitMet(A)).toBe("addressSpent");
    // It spends the last of its own day and of everyone's at once.
    expect(usage.spend(B, 10)).toBe("siteSpent");
    expect(usage.limitMet(A)).toBe("siteSpent");
  });

  it("starts the next day as bytes are spent in it, though no one connected since", () => {
    const usage = usageOf({ addressDailyBytes: 100 });
    usage.spend(A, 100);
    vi.setSystemTime(DAY_ENDS);
    expect(usage.spend(A, 100)).toBe("addressSpent");
  });

  it("holds no one to a limit not set", () => {
    const usage = usageOf({});
    usage.open(A);
    expect(usage.spend(A, 1e12)).toBeNull();
    expect(usage.limitMet(A)).toBeNull();
  });
});
