import { isIP } from "node:net";
import { liveSyncDayEnds, type LiveSyncLimit } from "@copypaste/protocol/wire";

/** What the server holds each client address, and all of them together, to; null: no such limit. */
export type UsageLimits = {
  /** The connections one address may hold at once. */
  addressConnections: number | null;
  /** The bytes one address may spend in a UTC day. */
  addressDailyBytes: number | null;
  /** The bytes every address together may spend in a UTC day, the announcements' included. */
  dailyBytes: number | null;
};

/** The groups of an IPv6 address: eight, the first four its network's. */
const IPV6_GROUPS = 8;
const NETWORK_GROUPS = 4;

/**
 * What `address` is counted as: itself, or an IPv6 address's /64, which one subscriber holds whole,
 * as the database counts its budgets (`address_budget_key`).
 */
export function networkOf(address: string): string {
  if (isIP(address) !== 6) return address;
  // The URL parser writes an address one way, whatever way it came: lower case, no IPv4 part.
  const written = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head = "", tail] = written.split("::");
  const start = head === "" ? [] : head.split(":");
  const end = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : IPV6_GROUPS - start.length - end.length;
  const groups = [...start, ...Array<string>(zeros).fill("0"), ...end];
  return `${groups.slice(0, NETWORK_GROUPS).join(":")}::/64`;
}

/**
 * The connections each network (`networkOf`) holds and the bytes it spent today, in memory: a
 * server started again has counted nothing. A day's bytes are forgotten as the UTC day ends.
 */
export function createUsage(limits: UsageLimits) {
  const connections = new Map<string, number>();
  let spent = new Map<string, number>();
  let spentByAll = 0;
  let dayEnds = 0;

  const startDayIfOver = () => {
    const now = Date.now();
    if (now < dayEnds) return;
    dayEnds = liveSyncDayEnds(now);
    spent = new Map();
    spentByAll = 0;
  };

  const reaches = (amount: number, limit: number | null) => limit !== null && amount >= limit;

  return {
    /**
     * The limit that refuses `network` a new connection now, the one that lasts longest for the
     * most first; null when none does.
     */
    limitMet(network: string): LiveSyncLimit | null {
      startDayIfOver();
      if (reaches(spentByAll, limits.dailyBytes)) return "siteSpent";
      if (reaches(spent.get(network) ?? 0, limits.addressDailyBytes)) return "addressSpent";
      if (reaches(connections.get(network) ?? 0, limits.addressConnections)) return "addressFull";
      return null;
    },
    /** Counts a connection `network` opened; returns what stops counting it, once it closed. */
    open(network: string): () => void {
      connections.set(network, (connections.get(network) ?? 0) + 1);
      return () => {
        const left = (connections.get(network) ?? 0) - 1;
        if (left > 0) connections.set(network, left);
        else connections.delete(network);
      };
    },
    /**
     * Adds `bytes` to the day of `network` and of them all. Returns the day these spent the last
     * of, once for each, the site's before the network's: its connections are to be ended. Null
     * when neither ran out just now.
     */
    spend(network: string, bytes: number): "siteSpent" | "addressSpent" | null {
      startDayIfOver();
      const before = { all: spentByAll, network: spent.get(network) ?? 0 };
      spentByAll += bytes;
      spent.set(network, before.network + bytes);
      const runsOut = (from: number, limit: number | null) =>
        reaches(from + bytes, limit) && !reaches(from, limit);
      if (runsOut(before.all, limits.dailyBytes)) return "siteSpent";
      if (runsOut(before.network, limits.addressDailyBytes)) return "addressSpent";
      return null;
    },
    /** The bytes every address together spent today. */
    spentToday(): number {
      startDayIfOver();
      return spentByAll;
    },
  };
}
