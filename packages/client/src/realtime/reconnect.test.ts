import { docOneLine } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { longestReconnectWait, RECONNECT_BASE_MS, RECONNECT_MAX_MS } from "./reconnect.ts";

const LIVE_SYNC = "docs/architecture/live-sync.md";
const range = (ceilingMs: number) => `${ceilingMs / 2 / 1000}–${ceilingMs / 1000} s`;

describe("the docs' reconnect waits", () => {
  it.each([`reconnects after ${range(RECONNECT_BASE_MS)}`, `up to ${range(RECONNECT_MAX_MS)}`])(
    "live-sync.md states %j as the code has it",
    (fact) => {
      expect(docOneLine(LIVE_SYNC)).toContain(fact);
    },
  );
});

describe("longestReconnectWait", () => {
  it("doubles from the base wait each reconnect in a row, up to the longest", () => {
    expect([0, 1, 2, 3].map(longestReconnectWait)).toEqual([
      RECONNECT_BASE_MS,
      2 * RECONNECT_BASE_MS,
      4 * RECONNECT_BASE_MS,
      RECONNECT_MAX_MS,
    ]);
  });
});
