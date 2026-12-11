import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import {
  dropClipEntriesAsAuthorized,
  findClipEntries,
  sendClipEntryAsAuthorized,
} from "./clip-entries.ts";
import { conflict, fake, fakeDb, resetFake } from "./test/fake-db.ts";

beforeEach(resetFake);

const clip = { id: "c1", burn_after_read: false, key_id: "key-1" };
const KEY = "66666666-6666-4666-8666-666666666666";

describe("findClipEntries", () => {
  it("reads the clip's entries, its entry key pair and its links", async () => {
    const found = {
      entry_key: { key_id: "key-1", public_key: "public", private_key: "wrapped" },
      entries: [{ seq: 1, key_id: "key-1", entry: "sealed" }],
      links: [{ link_id: "l1", kind: "write", secret: "sealed secret", key_id: "key-1" }],
    };
    fake.answer = { data: found, error: null };
    expect(await findClipEntries(fakeDb, "c1", null)).toEqual(found);
    expect(fake.rpcCalls).toEqual([["find_clip_entries", { p_clip_id: "c1" }]]);
  });

  it("finds none for no clip", async () => {
    expect(await findClipEntries(fakeDb, "c1", null)).toBeNull();
  });
});

describe("sendClipEntryAsAuthorized", () => {
  const sent = { linkId: "l1", keyId: "key-1", entry: "sealed", maxEntries: 5, maxBytes: 100 };

  it("sends the entry by its link, under the key it was sealed to, with its request", async () => {
    fake.answer = { data: { status: "full" }, error: null };
    expect(await sendClipEntryAsAuthorized(fakeDb, clip, sent, KEY, null)).toEqual({
      status: "full",
    });
    expect(fake.rpcCalls).toEqual([
      [
        "send_clip_entry_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: false,
          p_key_id: "key-1",
          p_link_id: "l1",
          p_entry: "sealed",
          p_max_entries: 5,
          p_max_bytes: 100,
          p_idempotency_key: KEY,
        },
      ],
    ]);
  });

  it("sends an entry as written under no key, whatever key the clip was read under", async () => {
    await sendClipEntryAsAuthorized(fakeDb, clip, { ...sent, keyId: null }, null, null);
    const args = defined(fake.rpcCalls[0])[1];
    expect(args).toMatchObject({ p_key_id: null });
    expect(args).not.toHaveProperty("p_idempotency_key");
  });

  it("throws the database's error", async () => {
    fake.answer = conflict("XX000", "boom");
    await expect(sendClipEntryAsAuthorized(fakeDb, clip, sent, KEY, null)).rejects.toMatchObject({
      message: "boom",
    });
  });
});

describe("dropClipEntriesAsAuthorized", () => {
  it("drops the entries named from the clip as authorized, under its key", async () => {
    const dropped = { status: "ok", pending_entries: 2, announce_on: { id: "c1" } };
    fake.answer = { data: dropped, error: null };
    const taken = { through: 9, count: 3 };
    expect(await dropClipEntriesAsAuthorized(fakeDb, clip, taken)).toEqual(dropped);
    expect(fake.rpcCalls).toEqual([
      [
        "drop_clip_entries_as_authorized",
        {
          p_clip_id: "c1",
          p_burn_after_read: false,
          p_key_id: "key-1",
          p_through: 9,
          p_count: 3,
        },
      ],
    ]);
  });
});
