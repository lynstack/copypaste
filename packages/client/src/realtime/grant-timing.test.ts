import { describe, expect, it } from "vitest";
import { grantRunsLow, TOKEN_REFRESH_MARGIN_SECONDS } from "./grant-timing.ts";

describe("grantRunsLow", () => {
  const NOW_MS = 1_000_000_000;
  const expiringIn = (seconds: number) => ({ expiresAt: NOW_MS / 1000 + seconds });

  it("asks for a new grant with less than the margin left, not at it", () => {
    expect(grantRunsLow(expiringIn(TOKEN_REFRESH_MARGIN_SECONDS), NOW_MS)).toBe(false);
    expect(grantRunsLow(expiringIn(TOKEN_REFRESH_MARGIN_SECONDS - 1), NOW_MS)).toBe(true);
  });
});
