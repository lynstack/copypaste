import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { formatRemaining, nextTickMs } from "./countdown";

const S = 1000;
const M = 60 * S;
const H = 60 * M;

describe("formatRemaining", () => {
  it.each([
    [-5 * S, "0:00"],
    [0, "0:00"],
    [59 * S, "0:59"],
    [14 * M + 5 * S, "14:05"],
    [H + 30 * M, "1h 30m"],
    [26 * H, "1d 2h"],
  ])("formats %d ms as %j", (ms, expected) => {
    expect(formatRemaining(ms, MESSAGES.en)).toBe(expected);
  });

  it("names the units in the page's language", () => {
    expect(formatRemaining(26 * H, MESSAGES.vi)).toBe("1 ngày 2 giờ");
  });
});

describe("nextTickMs", () => {
  it.each([
    ["a second, with a minute left", M, S],
    ["a second, with exactly an hour left", H, S],
    ["past the next minute, with an hour and a half second left", H + 500, 501],
    ["past the next minute, with hours left", 5 * H + 30 * S, 30 * S + 1],
    ["past the next hour, with days left", 26 * H + 90 * S, 90 * S + 1],
    ["past the next hour, with exactly a day left", 24 * H, 1],
    ["a millisecond, on a whole minute", 2 * H, 1],
  ])("waits %s", (_, remaining, wait) => {
    expect(nextTickMs(remaining)).toBe(wait);
  });

  it.each([H + 500, 5 * H + 30 * S, 2 * H, 24 * H, 26 * H + 90 * S, 3 * 24 * H + 7])(
    "changes the text it waits for at %d ms left, and not a millisecond before",
    (remaining) => {
      const wait = nextTickMs(remaining);
      const shown = formatRemaining(remaining, MESSAGES.en);
      expect(formatRemaining(remaining - wait, MESSAGES.en)).not.toBe(shown);
      expect(formatRemaining(remaining - wait + 1, MESSAGES.en)).toBe(shown);
    },
  );
});
