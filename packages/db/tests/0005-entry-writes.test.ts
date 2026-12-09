import { MAX_LOG_UPDATES, MAX_STORED_CRDT_STATE_BYTES } from "@copypaste/core/limits";
import {
  ENTRY_LIMITS,
  entryOf,
  SEND_ENTRY_CASES,
  seqThrough,
  TAKE_ENTRIES_CASES,
  type TakeEntriesCase,
} from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { describe, expect, it } from "vitest";
import { clipWithEntries, entriesOf, giveWriteLink, sendEntry } from "./entry-db.ts";
import {
  addLink,
  ENTRY_KEY_MAC,
  link,
  PLAIN_SECRET,
  removeLink,
  SEALED_SECRET,
} from "./link-db.ts";
import { keptRequest, REQUEST_KEY } from "./request-db.ts";
import {
  createClip,
  createClipInSlots,
  db,
  ENTRY_KEY,
  keySlot,
  one,
  PROOF_HASH,
  setupMigratedDb,
  subjectOf,
} from "./test-db.ts";

setupMigratedDb();

const versionOf = async (clipId: string) =>
  (await one<{ version: number }>("select version from clips where id = $1", [clipId])).version;

const expiryOf = async (clipId: string) =>
  (await one<{ at: string }>("select expires_at::text as at from clips where id = $1", [clipId]))
    .at;

describe("send_clip_entry_as_authorized", () => {
  it("keeps the entry in the order sent, with the clip's name and channels to tell", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    const { slug } = await one<{ slug: string }>("select slug from clips where id = $1", [clipId]);
    const first = await sendEntry(clipId, linkId, "one");
    expect(first).toEqual({
      status: "ok",
      seq: first.seq,
      slug,
      announce_on: subjectOf(clipId, { clip_links: [{ link_id: linkId, kind: "write" }] }),
    });
    const second = await sendEntry(clipId, linkId, "two");
    expect(await entriesOf(clipId)).toEqual([
      { seq: first.seq, key_id: null, entry: "one" },
      { seq: second.seq, key_id: null, entry: "two" },
    ]);
    expect(defined(second.seq)).toBeGreaterThan(defined(first.seq));
  });

  it("moves no version and renews no clip kept while in use", async () => {
    const clipId = await createClip(null);
    const linkId = await giveWriteLink(clipId);
    await db.query("update clips set expires_at = now() + interval '1 hour' where id = $1", [
      clipId,
    ]);
    const before = { version: await versionOf(clipId), expiry: await expiryOf(clipId) };
    expect((await sendEntry(clipId, linkId, "one")).status).toBe("ok");
    expect({ version: await versionOf(clipId), expiry: await expiryOf(clipId) }).toEqual(before);
  });

  it("keeps its request with the entry's seq, and a copy waiting on it is replayed", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    const version = await versionOf(clipId);
    const first = await sendEntry(clipId, linkId, "one", { idempotencyKey: REQUEST_KEY });
    expect(await keptRequest()).toMatchObject({
      clip_id: clipId,
      version,
      answer: { entry: first.seq },
    });
    expect(await sendEntry(clipId, linkId, "one", { idempotencyKey: REQUEST_KEY })).toEqual({
      status: "replayed",
    });
    expect(await entriesOf(clipId)).toHaveLength(1);
  });

  it("keeps no request it refused", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    const sent = { maxEntries: 0, idempotencyKey: REQUEST_KEY };
    expect(await sendEntry(clipId, linkId, "one", sent)).toEqual({ status: "full" });
    expect(await keptRequest()).toBeUndefined();
  });
});

describe("send_clip_entry_as_authorized by the send-entry cases", () => {
  const OTHER_KEY = "key-0";

  it.each(SEND_ENTRY_CASES)("answers $when: $outcome", async ({ clip, send, outcome }) => {
    const keyId = clip?.keyed === "encrypted" ? "key-1" : null;
    const secret = keyId === null ? PLAIN_SECRET : SEALED_SECRET;
    const links = { write: link("write", secret), read: link("read", secret) };
    const off = link("write", secret);
    let clipId: string = crypto.randomUUID();
    if (clip) {
      clipId = keyId === null ? await createClip() : await createClipInSlots();
      await addLink(clipId, links.write, { keyId });
      await addLink(clipId, links.read, { keyId });
      await addLink(clipId, off, { keyId });
      await removeLink(clipId, off.link_id, false, keyId);
    }
    const by = {
      write: () => links.write.link_id,
      read: () => links.read.link_id,
      off: () => off.link_id,
      "other clip's": async () => giveWriteLink(await createClip()),
    };
    const sent = {
      burn: send.burnChanged ?? false,
      keyId: { "clip's": keyId, other: OTHER_KEY, none: null }[send.key],
      maxEntries: ENTRY_LIMITS.entries,
      maxBytes: ENTRY_LIMITS.bytes,
      idempotencyKey: REQUEST_KEY,
    };
    const linkId = await by[send.by]();
    for (const bytes of clip?.holds ?? []) {
      await sendEntry(clipId, links.write.link_id, entryOf(bytes), { keyId });
    }
    // The first copy of a request sent again, which committed: sealed to the clip's key.
    if (send.replayed) await sendEntry(clipId, linkId, entryOf(send.bytes), { ...sent, keyId });
    if (send.otherWrite) {
      await db.query("select copypaste.record_clip_request($1, $2, 'add_link', 1, $3::jsonb)", [
        REQUEST_KEY,
        clipId,
        JSON.stringify({ link_id: linkId }),
      ]);
    }
    if (clip?.expired) {
      await db.query("update clips set expires_at = now() - interval '1 second' where id = $1", [
        clipId,
      ]);
    }
    const before = await entriesOf(clipId);
    const answer = await sendEntry(clipId, linkId, entryOf(send.bytes), sent);
    if (outcome === "ok") expect(answer.status).toBe("ok");
    else expect(answer).toEqual({ status: outcome });
    expect(await entriesOf(clipId)).toEqual(
      outcome === "ok"
        ? [...before, { seq: answer.seq, key_id: keyId, entry: entryOf(send.bytes) }]
        : before,
    );
  });
});

const take = async (clipId: string, through: number, count: number | null) =>
  (
    await one<{ taken: boolean }>("select copypaste.take_clip_entries($1, $2, $3) as taken", [
      clipId,
      through,
      count,
    ])
  ).taken;

describe("take_clip_entries", () => {
  it("takes nothing when told no count", async () => {
    const clipId = await createClip();
    const { entries } = await clipWithEntries(clipId, ["one", "two"]);
    expect(await take(clipId, defined(entries[1]).seq, null)).toBe(false);
    expect(await entriesOf(clipId)).toEqual(entries);
  });

  it("never takes another clip's entries", async () => {
    const clipId = await createClip();
    const other = await createClip();
    const { entries } = await clipWithEntries(other, ["theirs"]);
    expect(await take(clipId, defined(entries[0]).seq, 1)).toBe(false);
    expect(await entriesOf(other)).toEqual(entries);
  });
});

type Dropped = { status: string; pending_entries?: number };
const drop = async (
  clipId: string,
  through: number,
  count: number,
  { burn = false, keyId = null as string | null } = {},
) =>
  (
    await one<{ r: Dropped }>(
      "select copypaste.drop_clip_entries_as_authorized($1, $2, $3, $4, $5) as r",
      [clipId, burn, keyId, through, count],
    )
  ).r;

describe("drop_clip_entries_as_authorized", () => {
  it("drops the entries named, moving no version, and says how many are left", async () => {
    const clipId = await createClip();
    const { linkId, entries } = await clipWithEntries(clipId, ["one", "two", "three"]);
    const version = await versionOf(clipId);
    expect(await drop(clipId, defined(entries[1]).seq, 2)).toEqual({
      status: "ok",
      pending_entries: 1,
      announce_on: subjectOf(clipId, { clip_links: [{ link_id: linkId, kind: "write" }] }),
    });
    expect(await entriesOf(clipId)).toEqual([entries[2]]);
    expect(await versionOf(clipId)).toBe(version);
  });

  it("is gone for no clip, and changed when what it was authorized against moved", async () => {
    expect(await drop(crypto.randomUUID(), 1, 1)).toEqual({ status: "gone" });
    const clipId = await createClip();
    const { entries } = await clipWithEntries(clipId, ["one"]);
    const seq = defined(entries[0]).seq;
    expect(await drop(clipId, seq, 1, { burn: true })).toEqual({ status: "changed" });
    expect(await drop(clipId, seq, 1, { keyId: "key-1" })).toEqual({ status: "changed" });
    expect(await entriesOf(clipId)).toEqual(entries);
  });
});

type Appended = { status: string; clip?: { version: number; pending_entries: number } };
const appendMerging = async (clipId: string, through: number | null, count: number | null) =>
  (
    await one<{ r: Appended }>(
      `select copypaste.append_clip_update_as_authorized(
         $1, false, null, 1, 'dQ==', $2, $3, null, null, $4, $5) as r`,
      [clipId, MAX_LOG_UPDATES, MAX_STORED_CRDT_STATE_BYTES, through, count],
    )
  ).r;

describe("append_clip_update_as_authorized, merging entries", () => {
  it("leaves the clip's entries to an append that merges none", async () => {
    const clipId = await createClip();
    const { entries } = await clipWithEntries(clipId, ["one"]);
    expect((await appendMerging(clipId, null, null)).status).toBe("ok");
    expect(await entriesOf(clipId)).toEqual(entries);
  });
});

describe("take_clip_entries by the take-entries cases", () => {
  /** A clip holding as many entries as a case names, and the seq its take names. */
  const holding = async ({ held, take: taken }: TakeEntriesCase) => {
    const clipId = await createClip();
    const texts = Array.from({ length: held }, (_, i) => `entry ${i + 1}`);
    const { entries } = await clipWithEntries(clipId, texts);
    const through = seqThrough(
      entries.map((e) => e.seq),
      taken.through,
    );
    // What the clip holds after: the entries past the one named once taken, else every one.
    return { clipId, through, left: taken.through > 0 ? entries.slice(taken.through) : entries };
  };

  it.each(TAKE_ENTRIES_CASES)("takes $when: $taken", async (c) => {
    const { clipId, through, left } = await holding(c);
    const before = await entriesOf(clipId);
    expect(await take(clipId, through, c.take.count)).toBe(c.taken);
    expect(await entriesOf(clipId)).toEqual(c.taken ? left : before);
  });

  it.each(TAKE_ENTRIES_CASES)("a drop takes $when: $taken", async (c) => {
    const { clipId, through, left } = await holding(c);
    const before = await entriesOf(clipId);
    const dropped = await drop(clipId, through, c.take.count);
    if (c.taken) expect(dropped).toMatchObject({ status: "ok", pending_entries: left.length });
    else expect(dropped).toEqual({ status: "entriesChanged" });
    expect(await entriesOf(clipId)).toEqual(c.taken ? left : before);
  });

  it.each(TAKE_ENTRIES_CASES)("an append that merges them takes $when: $taken", async (c) => {
    const { clipId, through, left } = await holding(c);
    const before = { entries: await entriesOf(clipId), version: await versionOf(clipId) };
    const appended = await appendMerging(clipId, through, c.take.count);
    expect(appended).toEqual(
      c.taken
        ? expect.objectContaining({
            status: "ok",
            clip: expect.objectContaining({
              version: before.version + 1,
              pending_entries: left.length,
            }),
          })
        : { status: "entriesChanged" },
    );
    // Refused, it stored nothing: neither its update nor a version.
    expect(await entriesOf(clipId)).toEqual(c.taken ? left : before.entries);
    expect(await versionOf(clipId)).toBe(before.version + (c.taken ? 1 : 0));
    const { updates } = await one<{ updates: number }>(
      "select count(*)::int as updates from clip_updates where clip_id = $1",
      [clipId],
    );
    expect(updates).toBe(c.taken ? 1 : 0);
  });
});

describe("a clip's entries", () => {
  it("go with their clip", async () => {
    const clipId = await createClip();
    await clipWithEntries(clipId, ["one"]);
    await db.query("delete from clips where id = $1", [clipId]);
    const { held } = await one<{ held: number }>("select count(*)::int as held from clip_entries");
    expect(held).toBe(0);
  });

  it("stay when the link they were sent by is turned off", async () => {
    const clipId = await createClip();
    const { linkId, entries } = await clipWithEntries(clipId, ["one"]);
    await removeLink(clipId, linkId);
    expect(await entriesOf(clipId)).toEqual(entries);
  });
});

describe("create_clip, an encrypted clip's entry key pair", () => {
  const create = (entryKey: object | null) =>
    one<{ made: Record<string, unknown> }>(
      `select copypaste.create_clip('keyed', '', null, null, null, true, 'key-1', $1, $2::jsonb,
         false, 'hash', now() + interval '15 minutes', p_entry_key => $3::jsonb) as made`,
      [PROOF_HASH, JSON.stringify([keySlot("passphrase")]), entryKey && JSON.stringify(entryKey)],
    ).then((r) => r.made);

  it("is kept with the clip, the private key never returned", async () => {
    const made = await create(ENTRY_KEY);
    expect(made).toMatchObject({ entry_public_key: ENTRY_KEY.public_key });
    expect(made).not.toHaveProperty("entry_private_key");
    const stored = await one<{ entry_public_key: string; entry_private_key: string }>(
      "select entry_public_key, entry_private_key from clips where id = $1",
      [made.id],
    );
    expect(stored).toEqual({
      entry_public_key: ENTRY_KEY.public_key,
      entry_private_key: ENTRY_KEY.private_key,
    });
  });

  it("is refused for an unencrypted clip", async () => {
    await expect(
      one(
        `select copypaste.create_clip('plain', '', null, null, null, false, null, null, null,
           false, 'hash', now() + interval '15 minutes', p_entry_key => $1::jsonb)`,
        [JSON.stringify(ENTRY_KEY)],
      ),
    ).rejects.toThrow(/clips_entry_key_iff_encrypted/);
  });
});

describe("add_clip_link_as_authorized, a write-only link's code of the entry public key", () => {
  const macOf = async (clipId: string, linkId: string) =>
    (
      await one<{ mac: string | null }>(
        "select entry_key_mac as mac from clip_links where clip_id = $1 and link_id = $2",
        [clipId, linkId],
      )
    ).mac;

  it("is kept with a link given, and with one given in place of another", async () => {
    const clipId = await createClipInSlots();
    const first = link("write", SEALED_SECRET);
    await addLink(clipId, first, { keyId: "key-1" });
    expect(await macOf(clipId, first.link_id)).toBe(ENTRY_KEY_MAC);
    const second = { ...link("write", SEALED_SECRET), entry_key_mac: "N".repeat(43) + "=" };
    await addLink(clipId, second, { keyId: "key-1", replaces: first.link_id });
    expect(await macOf(clipId, second.link_id)).toBe(second.entry_key_mac);
  });

  it("is none for an unencrypted clip's link", async () => {
    const clipId = await createClip();
    const linkId = await giveWriteLink(clipId);
    expect(await macOf(clipId, linkId)).toBeNull();
  });
});
