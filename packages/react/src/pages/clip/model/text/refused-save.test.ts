import { describe, expect, it, vi } from "vitest";
import { ApiError } from "#/shared/api";
import { catchUpApplies, MAX_MERGE_ATTEMPTS, mergeAfterStale } from "./refused-save";
import { ClipState } from "../session/clip-state";

describe("catchUpApplies", () => {
  const key = {} as CryptoKey;
  const clip = "2026-01-01T00:00:00.000Z";
  const now = { key, keyId: "keyid", writable: true, generation: 2, createdAt: clip };
  const from = { key, keyId: "keyid" };
  const refused = { generation: 2, createdAt: clip };
  const catchUp = { createdAt: clip };

  it("applies to the text as the refused save left it", () => {
    expect(catchUpApplies(now, from, refused, catchUp)).toBe(true);
  });

  it.each([
    ["another key since", { ...now, key: {} as CryptoKey }, catchUp],
    ["another key id since", { ...now, keyId: "other" }, catchUp],
    ["text no longer writable (locked, sealed, ended)", { ...now, writable: false }, catchUp],
    ["a doc replaced since", { ...now, generation: 3 }, catchUp],
    ["another clip shown since", { ...now, createdAt: "2026-02-01T00:00:00.000Z" }, catchUp],
    ["a catch-up of another clip", now, { createdAt: "2026-02-01T00:00:00.000Z" }],
  ])("doesn't apply to %s", (_case, textNow, answered) => {
    expect(catchUpApplies(textNow, from, refused, answered)).toBe(false);
  });
});

describe("mergeAfterStale", () => {
  const from = { key: null, keyId: null };
  const sent = { version: 3, createdAt: "2026-01-01T00:00:00.000Z", generation: 0 };
  const stale = () => new ApiError(409, "refused", { code: "stale" });

  it.each([
    ["a refusal other than stale", new ApiError(409, "refused", { code: "encryption" }), 1],
    ["an error that isn't a refusal", new TypeError("offline"), 1],
    ["a stale refusal on the last round", stale(), MAX_MERGE_ATTEMPTS],
  ])("rethrows %s without loading", async (_case, err, attempt) => {
    const reload = vi.fn(() => Promise.resolve(null));
    const round = { attempt, from, sent };
    await expect(mergeAfterStale(new ClipState("my-clip"), reload, err, round)).rejects.toBe(err);
    expect(reload).not.toHaveBeenCalled();
  });

  it("loads after a stale refusal with rounds left, then says whether to send again", async () => {
    const reload = vi.fn(() => Promise.resolve(null));
    const round = { attempt: MAX_MERGE_ATTEMPTS - 1, from, sent };
    // Still loading after the load: no writable text to save again.
    const sendAgain = await mergeAfterStale(new ClipState("my-clip"), reload, stale(), round);
    expect(sendAgain).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
