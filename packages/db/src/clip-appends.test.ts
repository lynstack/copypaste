import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import { appendClipUpdateAsAuthorized } from "./clip-appends.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

describe("appendClipUpdateAsAuthorized", () => {
  const clip = { id: "c1", burn_after_read: true, key_id: "k1" };
  const append = {
    keyId: null,
    after: 4,
    update: "dQ==",
    maxUpdates: 100,
    maxBytes: 1_000,
    saveId: "s2",
    beside: "s1",
    entries: null,
  };

  it("appends over the clip as authorized, naming its save and the one beside it", async () => {
    fake.answer = { data: { status: "full" }, error: null };
    expect(await appendClipUpdateAsAuthorized(fakeDb, clip, append, null, null)).toEqual({
      status: "full",
    });
    expect(fake.rpcCalls).toEqual([
      [
        "append_clip_update_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: true,
          p_key_id: null,
          p_after: 4,
          p_update: "dQ==",
          p_max_updates: 100,
          p_max_bytes: 1_000,
          p_save_id: "s2",
          p_beside: "s1",
        },
      ],
    ]);
  });

  it("names the entries its update merges, by the last one's seq and their count", async () => {
    const entries = { through: 9, count: 3 };
    await appendClipUpdateAsAuthorized(fakeDb, clip, { ...append, entries }, null, null);
    expect(defined(fake.rpcCalls[0])[1]).toMatchObject({
      p_entries_through: 9,
      p_entries_count: 3,
    });
  });

  it("names no entries for an append that merges none", async () => {
    await appendClipUpdateAsAuthorized(fakeDb, clip, append, null, null);
    const args = defined(fake.rpcCalls[0])[1];
    expect(args).not.toHaveProperty("p_entries_through");
    expect(args).not.toHaveProperty("p_entries_count");
  });

  it("names no save, nor one beside it, for an append that names none", async () => {
    await appendClipUpdateAsAuthorized(
      fakeDb,
      clip,
      { ...append, saveId: null, beside: null },
      null,
      null,
    );
    const args = defined(fake.rpcCalls[0])[1];
    expect(args).not.toHaveProperty("p_save_id");
    expect(args).not.toHaveProperty("p_beside");
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(
      appendClipUpdateAsAuthorized(fakeDb, clip, append, null, null),
    ).rejects.toMatchObject({
      message: "boom",
    });
  });
});
