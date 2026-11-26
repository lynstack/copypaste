import { describe, expect, it } from "vitest";
import { isLiveFile } from "./files.ts";
import { LIVE_FILE_CASES } from "./live-file-cases.ts";

describe("isLiveFile by the live file cases", () => {
  const now = Date.parse("2026-03-01T00:00:00.000Z");

  const at = (ms: number) => new Date(now + ms).toISOString();

  it.each(LIVE_FILE_CASES)("$when: $live", ({ uploaded, confirmByMs, expiresAtMs, live }) => {
    const expires_at = expiresAtMs === null ? null : at(expiresAtMs);
    expect(isLiveFile({ uploaded, confirm_by: at(confirmByMs), expires_at }, now)).toBe(live);
  });
});
