import { KEPT_WHILE_USED_CASES } from "@copypaste/protocol/cases";
import { beforeEach, expect, it, vi } from "vitest";
import { clipRow } from "./clip-fixtures.ts";
import { moveOn, resetWorld } from "./clip-route-state.ts";

const NOW = Date.parse("2026-01-01T00:00:00.000Z");
const at = (ms: number) => new Date(NOW + ms).toISOString();
const HOUR_MS = 60 * 60 * 1000;

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ now: NOW });
});

it.each(KEPT_WHILE_USED_CASES)("a write, as the database's trigger: $when", (c) => {
  const before = at(c.kept ? 24 * HOUR_MS : HOUR_MS);
  const clip = clipRow({
    kept_while_used: c.kept,
    kept_days: c.kept ? 5 : null,
    expires_at: before,
  });
  const set = at(2 * HOUR_MS);
  const patch = {
    none: { expires_at: null, kept_days: 5 },
    nothing: {},
    another: { expires_at: set },
  }[c.sets];
  const moved = moveOn(clip, { content: "words", ...patch });
  const window = at(5 * 24 * HOUR_MS);
  const expires = { window, "as before": before, "as set": set }[c.after.expires];
  expect(moved).toMatchObject({
    kept_while_used: c.after.kept,
    kept_days: c.after.kept ? 5 : null,
    expires_at: expires,
    version: 2,
  });
});
