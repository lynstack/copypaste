import { createHmac } from "node:crypto";
import { doc, NAME_CASE } from "@copypaste/vitest-config";
import { describe, expect, it, vi } from "vitest";
import {
  attemptUnlock,
  isPassValid,
  issuePass,
  UNLOCK_COOKIE,
  UNLOCK_SECONDS,
  WRONG_PASSWORD_DELAY_MS,
} from "./unlock-pass";

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

describe("unlock pass", () => {
  it("gives a pass valid now for the exact password, at once", async () => {
    vi.useFakeTimers({ now: NOW });
    const pass = await attemptUnlock("open sesame", "open sesame");
    expect(pass).toBe(issuePass("open sesame", NOW));
    expect(isPassValid("open sesame", pass ?? undefined, NOW)).toBe(true);
  });

  it.each(["open sesame ", "Open sesame", ""])(
    "answers %j null, only after the wrong password's delay",
    async (attempt) => {
      vi.useFakeTimers();
      let settled = false;
      const pending = attemptUnlock("open sesame", attempt).finally(() => (settled = true));
      await vi.advanceTimersByTimeAsync(WRONG_PASSWORD_DELAY_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toBeNull();
    },
  );

  it("holds a pass valid until it expires", () => {
    const pass = issuePass("pw", NOW);
    expect(isPassValid("pw", pass, NOW)).toBe(true);
    expect(isPassValid("pw", pass, NOW + UNLOCK_SECONDS * 1000 - 1)).toBe(true);
    expect(isPassValid("pw", pass, NOW + UNLOCK_SECONDS * 1000)).toBe(false);
  });

  it("refuses a pass once the password changes", () => {
    expect(isPassValid("new", issuePass("old", NOW), NOW)).toBe(false);
  });

  it("refuses a pass whose expiry was pushed out or that is malformed", () => {
    const [, signature] = issuePass("pw", NOW).split(".");
    expect(isPassValid("pw", `${NOW + 400 * DAY}.${signature}`, NOW)).toBe(false);
    for (const pass of [undefined, "", "abc", `${NOW + DAY}`, `x.${signature}`, "1.2.3"]) {
      expect(isPassValid("pw", pass, NOW)).toBe(false);
    }
  });

  it("refuses a valid pass with a part appended", () => {
    expect(isPassValid("pw", `${issuePass("pw", NOW)}.x`, NOW)).toBe(false);
  });

  it("issues the passes it issued before, so a deploy keeps every visitor unlocked", () => {
    const ISSUED = Date.UTC(2026, 10, 29);
    expect(issuePass("correct horse battery", ISSUED)).toBe(
      "1798502400000.usOGug82Gy0UlqQf9RB2S5PX-vfXXzCWmOHHIMcatLw",
    );
  });

  it("signs with a key derived from the password, not the password itself", () => {
    const [expires, signature] = issuePass("pw", NOW).split(".");
    const fast = createHmac("sha256", "pw").update(`site-unlock:${expires}`).digest("base64url");
    expect(signature).not.toBe(fast);
  });
});

describe("the security doc", () => {
  it("states how long an unlock lasts", () => {
    expect(doc("docs/architecture/security.md")).toContain(
      `cookie valid ${UNLOCK_SECONDS / 86400} days`,
    );
  });
});

it("spells the unlock cookie in snake_case", () => {
  expect(UNLOCK_COOKIE).toMatch(NAME_CASE.snake);
});
