import { uploadPathOf } from "@copypaste/core/files";
import { MAX_LINK_SLOTS } from "@copypaste/core/limits";
import { isRefusalCode } from "@copypaste/core/refusals";
import { ADD_SLOT_CASES, type KeyWriteClip, REKEY_CASES } from "@copypaste/protocol/cases";
import { describe, expect, it } from "vitest";
import { clipWithEntries, entriesOf } from "./entry-db.ts";
import { addLink, ENTRY_KEY_MAC, link, linksOf, PLAIN_SECRET, SEALED_SECRET } from "./link-db.ts";
import { keptRequest, REQUEST_KEY } from "./request-db.ts";
import {
  atCommit,
  confirmUpload,
  createClip,
  createClipInSlots,
  ENTRY_KEY,
  ENTRY_PUBLIC_KEY,
  addFile,
  db,
  dueAt,
  keySlot,
  keySlotsOf,
  maybeOne,
  one,
  queued,
  registerFile,
  setupMigratedDb,
  WRAPPED_KEY,
} from "./test-db.ts";

setupMigratedDb();

/** A file's key wrapped under the new key, unlike `WRAPPED_KEY`. */
const REWRAPPED = "B".repeat(WRAPPED_KEY.length);
/** The new key's write proof's hash, unlike the clip's first (`PROOF_HASH`). */
const NEW_PROOF_HASH = "f".repeat(64);

type Answer = { status: string; clip?: Record<string, unknown> };

const stateOf = (clipId: string) =>
  maybeOne<Record<string, unknown>>(
    `select version, encrypted, key_id, write_proof_hash, content, crdt_state, snapshot_version,
       (select count(*)::int from clip_key_slots where clip_id = c.id) as slots
     from clips c where id = $1`,
    [clipId],
  );

const expire = (clipId: string) =>
  db.query("update clips set expires_at = now() - interval '1 second' where id = $1", [clipId]);

/**
 * The clip a key write case finds (`KeyWriteClip`), its key "key-1" unless unencrypted, its slots'
 * ids and its pending files' ids; for none, an id no clip has.
 */
async function clipOf(clip: KeyWriteClip | null) {
  if (!clip) return { clipId: crypto.randomUUID(), slotIds: [], fileIds: [] };
  const slots = [
    ...(clip.passphraseSlot === false ? [] : [keySlot("passphrase")]),
    ...Array.from({ length: clip.linkSlots ?? 0 }, () => keySlot("link")),
  ];
  const made = {
    plain: () => createClip(),
    encrypted: () => createClipInSlots(slots),
  };
  const clipId = await made[clip.keyed]();
  const fileIds: string[] = [];
  for (let i = 0; i < (clip.files ?? 0); i++) {
    fileIds.push((await addFile(clipId, { uploaded: false })).id);
  }
  const encrypted = clip.keyed === "encrypted";
  for (let i = 0; i < (clip.readLinks ?? 0); i++) {
    const given = link("read", encrypted ? SEALED_SECRET : PLAIN_SECRET);
    await addLink(clipId, given, { keyId: encrypted ? "key-1" : null });
  }
  if (clip.movedOn)
    await db.query("update clips set version = version + 1 where id = $1", [clipId]);
  if (clip.expired) await expire(clipId);
  const slotIds = encrypted ? slots.map((s) => s.slot_id) : [];
  return { clipId, slotIds, fileIds };
}

/**
 * The key a case's write names: the clip's own ("key-1", none if unencrypted), another, or none.
 */
function keyNamed(clip: KeyWriteClip | null, expects: "clip's" | "other" | "none" = "clip's") {
  if (expects === "other") return "key-0";
  return expects === "none" || clip?.keyed === "plain" ? null : "key-1";
}

describe("add_key_slot_as_authorized", () => {
  const addSlot = (
    clipId: string,
    slot: object,
    {
      burn = false,
      expectKeyId = "key-1",
      key = REQUEST_KEY,
    }: { burn?: boolean; expectKeyId?: string | null; key?: string } = {},
  ) =>
    one<{ r: Answer }>(
      "select copypaste.add_key_slot_as_authorized($1, $2, $3, $4::jsonb, $5) as r",
      [clipId, burn, expectKeyId, JSON.stringify(slot), key],
    ).then((row) => row.r);

  it("adds the slot under the clip's key, moving the version on once, with the request", async () => {
    const clipId = await createClipInSlots();
    const slot = keySlot("link");
    const answer = await addSlot(clipId, slot);
    expect(answer.status).toBe("ok");
    expect(answer.clip).toMatchObject({ id: clipId, version: 2 });
    expect(answer.clip?.clip_key_slots).toHaveLength(2);
    // After the clip's own: the last given.
    expect((await keySlotsOf(clipId)).at(-1)).toEqual({
      ...slot,
      key_id: "key-1",
      created_at: expect.any(String),
      seq: expect.any(Number),
    });
    expect(await stateOf(clipId)).toMatchObject({ version: 2, slots: 2 });
    expect(await keptRequest()).toMatchObject({
      clip_id: clipId,
      kind: "add_key_slot",
      version: 2,
    });
    await atCommit();
  });

  it(`adds link slots up to ${MAX_LINK_SLOTS}, beside the passphrase's`, async () => {
    const clipId = await createClipInSlots();
    for (let i = 0; i < MAX_LINK_SLOTS; i++) {
      const key = crypto.randomUUID();
      expect((await addSlot(clipId, keySlot("link"), { key })).status).toBe("ok");
    }
    expect(await stateOf(clipId)).toMatchObject({ slots: MAX_LINK_SLOTS + 1 });
  });

  it.each(ADD_SLOT_CASES)("answers $when: $outcome", async (c) => {
    const { clipId, slotIds } = await clipOf(c.clip);
    const recorded = {
      kept: clipId,
      anotherClip: c.add.record === "anotherClip" ? await createClip() : clipId,
      otherWrite: clipId,
      expired: clipId,
    };
    if (c.add.record) {
      await db.query("select copypaste.record_clip_request($1, $2, $3, 1)", [
        REQUEST_KEY,
        recorded[c.add.record],
        c.add.record === "otherWrite" ? "save" : "add_key_slot",
      ]);
    }
    if (c.add.record === "expired") {
      await db.query("update clip_requests set expires_at = now() - interval '1 second'");
    }
    const kept = await keptRequest();
    const before = await stateOf(clipId);
    const slot = keySlot(c.add.kind, c.add.idTaken ? { slot_id: slotIds[0] } : {});
    const answer = await addSlot(clipId, slot, {
      burn: c.add.burnChanged ?? false,
      expectKeyId: keyNamed(c.clip, c.add.expects),
    });
    expect(answer.status).toBe(c.outcome);
    if (c.outcome === "ok") {
      expect(await stateOf(clipId)).toMatchObject({ slots: Number(before?.slots) + 1 });
      return;
    }
    expect(await stateOf(clipId)).toEqual(before);
    expect(await keptRequest()).toEqual(kept);
  });
});

describe("rekey_clip_as_authorized", () => {
  const SAVE_ID = "77777777-7777-4777-8777-777777777777";
  const TEXT = {
    content: "sealed",
    crdt_state: "state",
    crdt_snapshot: "snap",
    last_save_id: SAVE_ID,
  };

  type Rekey = {
    burn?: boolean;
    version?: number;
    expectKeyId?: string | null;
    /** The slots it replaces: by default the clip's own; null names none, as no device sends. */
    expectSlotIds?: string[] | null;
    change?: object;
    keyId?: string | null;
    proof?: string | null;
    slots?: object[] | null;
    fileKeys?: Record<string, string> | null;
    /** The links in place of the clip's: by default none, as it holds none. */
    links?: object[];
    /** The new key's entry key pair: by default one, with a key. */
    entryKey?: object | null;
  };
  /**
   * Rekeys the clip as the API sends it: by default from "key-1" to "key-2" at version 1, naming
   * the slots the clip has.
   */
  const rekey = (clipId: string, r: Rekey = {}) =>
    one<{ r: Answer }>(
      `select copypaste.rekey_clip_as_authorized($1, $2, $3, $4,
         case when $11 then (select coalesce(array_agg(slot_id), '{}') from clip_key_slots
           where clip_id = $1) else $12::uuid[] end,
         $5::jsonb, $6, $7, $8::jsonb, $9::jsonb, $13::jsonb, $10, $14::jsonb) as r`,
      [
        clipId,
        r.burn ?? false,
        r.version ?? 1,
        r.expectKeyId === undefined ? "key-1" : r.expectKeyId,
        JSON.stringify(r.change ?? TEXT),
        r.keyId === undefined ? "key-2" : r.keyId,
        r.proof === undefined ? NEW_PROOF_HASH : r.proof,
        r.slots === null ? null : JSON.stringify(r.slots ?? [keySlot("link")]),
        r.fileKeys === null ? null : JSON.stringify(r.fileKeys ?? {}),
        REQUEST_KEY,
        r.expectSlotIds === undefined,
        r.expectSlotIds ?? null,
        JSON.stringify(r.links ?? []),
        r.entryKey === null || r.keyId === null ? null : JSON.stringify(r.entryKey ?? ENTRY_KEY),
      ],
    ).then((row) => row.r);
  /** Turns encryption off: no key, proof, slots nor file keys. */
  const OFF = { keyId: null, proof: null, slots: null, fileKeys: null } as const;

  /** A file of the clip registered under "key-1", its key wrapped; confirmed unless pending. */
  async function fileUnderKey1(clipId: string, { pending = false } = {}) {
    const fileId = crypto.randomUUID();
    expect(await registerFile(clipId, { fileId, keyId: "key-1", wrappedKey: WRAPPED_KEY })).toBe(
      "ok",
    );
    if (!pending) expect((await confirmUpload(clipId, fileId)).status).toBe("ok");
    const { storage_path } = await one<{ storage_path: string }>(
      "select storage_path from clip_files where id = $1",
      [fileId],
    );
    return { id: fileId, storage_path };
  }

  it("gives an encrypted clip another key, its slots and text replaced, once", async () => {
    const clipId = await createClipInSlots([keySlot("passphrase"), keySlot("link")]);
    await db.query("insert into clip_updates (clip_id, seq, crdt_update) values ($1, 1, 'u')", [
      clipId,
    ]);
    const slot = keySlot("passphrase");
    const answer = await rekey(clipId, { slots: [slot] });
    expect(answer.status).toBe("ok");
    expect(answer.clip).toMatchObject({ id: clipId, version: 2, key_id: "key-2" });
    expect(answer.clip?.clip_key_slots).toEqual([
      { ...slot, key_id: "key-2", created_at: expect.any(String), seq: expect.any(Number) },
    ]);
    expect(await stateOf(clipId)).toEqual({
      version: 2,
      encrypted: true,
      key_id: "key-2",
      write_proof_hash: NEW_PROOF_HASH,
      content: "sealed",
      crdt_state: "state",
      snapshot_version: 2,
      slots: 1,
    });
    // Sealed under the old key, every update is folded into the text sent.
    expect(
      await one("select count(*)::int as n from clip_updates where clip_id = $1", [clipId]),
    ).toEqual({ n: 0 });
    expect(
      await one("select crdt_snapshot, last_save_id from clips where id = $1", [clipId]),
    ).toEqual({ crdt_snapshot: "snap", last_save_id: SAVE_ID });
    expect(await keptRequest()).toMatchObject({
      clip_id: clipId,
      kind: "rekey",
      version: 2,
    });
    await atCommit();
  });

  it("gives the clip new links in place of its own, under the new key, in the order sent", async () => {
    const clipId = await createClipInSlots();
    const { link_id: readId } = await addLink(clipId, link("read", SEALED_SECRET), {
      keyId: "key-1",
    });
    await addLink(clipId, link("write", SEALED_SECRET), { keyId: "key-1" });
    const version = Number((await stateOf(clipId))?.version);
    const write = link("write", SEALED_SECRET);
    const read = link("read", SEALED_SECRET);
    expect((await rekey(clipId, { version, links: [write, read] })).status).toBe("ok");
    const { rows } = await db.query(
      "select kind, token_hash, key_id, read_slot from clip_links where clip_id = $1 order by seq",
      [clipId],
    );
    expect(rows).toEqual([
      { kind: "write", token_hash: write.token_hash, key_id: "key-2", read_slot: null },
      { kind: "read", token_hash: read.token_hash, key_id: "key-2", read_slot: read.read_slot },
    ]);
    // Every link shared before stops working.
    expect(await linksOf(clipId)).not.toContainEqual(expect.objectContaining({ link_id: readId }));
    await atCommit();
  });

  it("gives an unencrypted clip's links as written once encryption is off", async () => {
    const clipId = await createClipInSlots();
    await addLink(clipId, link("read", SEALED_SECRET), { keyId: "key-1" });
    const version = Number((await stateOf(clipId))?.version);
    await db.query("delete from clip_key_slots where clip_id = $1", [clipId]);
    const plain = link("read");
    expect((await rekey(clipId, { ...OFF, version, links: [plain] })).status).toBe("ok");
    expect(await linksOf(clipId)).toEqual([
      { link_id: expect.any(String), kind: "read", secret: PLAIN_SECRET, key_id: null },
    ]);
  });

  it("replaces an unencrypted clip's links though it stays unencrypted, its key unchanged", async () => {
    const clipId = await createClip();
    const { link_id: readId } = await addLink(clipId, link("read"));
    const version = Number((await stateOf(clipId))?.version);
    const plain = link("read");
    const change = { ...OFF, expectKeyId: null, expectSlotIds: [], version, links: [plain] };
    expect((await rekey(clipId, change)).status).toBe("ok");
    expect(readId).toEqual(expect.any(String));
    const links = await linksOf(clipId);
    expect(links).toHaveLength(1);
    expect(links).not.toContainEqual(expect.objectContaining({ link_id: readId }));
  });

  it.each([
    ["none in place of its read link", [], ["read"]],
    ["a write link in place of its read link", [link("write", SEALED_SECRET)], ["read"]],
    ["a link where it holds none", [link("read", SEALED_SECRET)], []],
  ])("refuses %s as linksChanged, changing nothing", async (_, links, held) => {
    const clipId = await createClipInSlots();
    for (const kind of held)
      await addLink(clipId, link(kind as "read", SEALED_SECRET), { keyId: "key-1" });
    const version = Number((await stateOf(clipId))?.version);
    const before = await stateOf(clipId);
    expect((await rekey(clipId, { version, links })).status).toBe("linksChanged");
    expect(await stateOf(clipId)).toEqual(before);
    expect(await linksOf(clipId)).toHaveLength(held.length);
  });

  it("wraps every live file's key again under the new key, pending ones included", async () => {
    const clipId = await createClipInSlots();
    const stored = await fileUnderKey1(clipId);
    const pending = await fileUnderKey1(clipId, { pending: true });
    const version = Number((await stateOf(clipId))?.version);
    const fileKeys = { [stored.id]: REWRAPPED, [pending.id]: REWRAPPED };
    expect((await rekey(clipId, { version, fileKeys })).status).toBe("ok");
    const { rows } = await db.query(
      "select key_id, wrapped_key from clip_files where clip_id = $1",
      [clipId],
    );
    expect(rows).toEqual([
      { key_id: "key-2", wrapped_key: REWRAPPED },
      { key_id: "key-2", wrapped_key: REWRAPPED },
    ]);
    await atCommit();
  });

  it("deletes the file rows no longer live, as the cleanup does, queuing their objects", async () => {
    const clipId = await createClipInSlots();
    const expired = await fileUnderKey1(clipId);
    const lapsed = await fileUnderKey1(clipId, { pending: true });
    await db.query("update clip_files set expires_at = now() - interval '1 second' where id = $1", [
      expired.id,
    ]);
    await db.query("update clip_files set confirm_by = now() - interval '1 second' where id = $1", [
      lapsed.id,
    ]);
    const version = Number((await stateOf(clipId))?.version);
    expect((await rekey(clipId, { version })).status).toBe("ok");
    expect(
      await one("select count(*)::int as n from clip_files where clip_id = $1", [clipId]),
    ).toEqual({ n: 0 });
    // A confirmed file's object goes now; a pending one's upload stays queued till it can't arrive.
    expect(await dueAt(expired.storage_path, "now()")).toBe(true);
    expect(await queued(uploadPathOf(lapsed.storage_path))).toBeDefined();
    await atCommit();
  });

  const entryKeyOf = (clipId: string) =>
    one<{ entry_public_key: string | null; entry_private_key: string | null }>(
      "select entry_public_key, entry_private_key from clips where id = $1",
      [clipId],
    );

  it("gives a new key its entry key pair, in place of the old key's", async () => {
    const clipId = await createClipInSlots();
    const entryKey = { public_key: "Q".repeat(ENTRY_PUBLIC_KEY.length), private_key: WRAPPED_KEY };
    expect((await rekey(clipId, { entryKey })).status).toBe("ok");
    expect(await entryKeyOf(clipId)).toEqual({
      entry_public_key: entryKey.public_key,
      entry_private_key: entryKey.private_key,
    });
    await atCommit();
  });

  it("leaves a clip turned unencrypted no entry key pair", async () => {
    const clipId = await createClipInSlots();
    expect(await entryKeyOf(clipId)).toEqual({
      entry_public_key: ENTRY_KEY.public_key,
      entry_private_key: ENTRY_KEY.private_key,
    });
    expect((await rekey(clipId, OFF)).status).toBe("ok");
    expect(await entryKeyOf(clipId)).toEqual({ entry_public_key: null, entry_private_key: null });
    await atCommit();
  });

  it("refuses an entry key pair with no key", async () => {
    const clipId = await createClipInSlots();
    await expect(
      one(
        `select copypaste.rekey_clip_as_authorized($1, false, 1, 'key-1',
           (select array_agg(slot_id) from clip_key_slots where clip_id = $1),
           $2::jsonb, null, null, null, null, '[]'::jsonb, null, $3::jsonb)`,
        [clipId, JSON.stringify(TEXT), JSON.stringify(ENTRY_KEY)],
      ),
    ).rejects.toMatchObject({ code: "22023" });
  });

  it("is refused while the clip holds entries, changing nothing and keeping no request", async () => {
    const clipId = await createClip();
    const { entries } = await clipWithEntries(clipId, ["sent in"]);
    const before = await stateOf(clipId);
    const kept = [link("write", SEALED_SECRET)];
    const rekeyed = await rekey(clipId, {
      expectKeyId: null,
      version: Number(before?.version),
      links: kept,
    });
    expect(rekeyed).toEqual({ status: "entriesPending" });
    expect(await stateOf(clipId)).toEqual(before);
    expect(await entriesOf(clipId)).toEqual(entries);
    expect(await keptRequest()).toBeUndefined();
  });

  it("keeps a write-only link's code of the new key's entry public key", async () => {
    const clipId = await createClip();
    await addLink(clipId, link("write"));
    const { version } = await one<{ version: number }>("select version from clips where id = $1", [
      clipId,
    ]);
    const given = link("write", SEALED_SECRET);
    expect((await rekey(clipId, { expectKeyId: null, version, links: [given] })).status).toBe("ok");
    const { mac } = await one<{ mac: string | null }>(
      "select entry_key_mac as mac from clip_links where clip_id = $1",
      [clipId],
    );
    expect(mac).toBe(ENTRY_KEY_MAC);
    expect(given.entry_key_mac).toBe(ENTRY_KEY_MAC);
    await atCommit();
  });

  it("keys a plain clip by slots", async () => {
    const clipId = await createClip();
    const answer = await rekey(clipId, { expectKeyId: null, keyId: "key-1" });
    expect(answer.status).toBe("ok");
    expect(await stateOf(clipId)).toMatchObject({
      version: 2,
      encrypted: true,
      key_id: "key-1",
      write_proof_hash: NEW_PROOF_HASH,
      slots: 1,
    });
    await atCommit();
  });

  it("turns an encrypted clip plain, its slots gone", async () => {
    const clipId = await createClipInSlots();
    expect((await rekey(clipId, { ...OFF, change: { ...TEXT, content: "plain" } })).status).toBe(
      "ok",
    );
    expect(await stateOf(clipId)).toMatchObject({
      version: 2,
      encrypted: false,
      key_id: null,
      write_proof_hash: null,
      content: "plain",
      slots: 0,
    });
    await atCommit();
  });

  it.each(REKEY_CASES)("answers $when: $outcome", async (c) => {
    const { clipId, slotIds, fileIds } = await clipOf(c.clip);
    const before = await stateOf(clipId);
    const slots = before ? await keySlotsOf(clipId) : [];
    const slotsNamed = {
      "clip's": slotIds,
      fewer: slotIds.slice(0, -1),
      extra: [...slotIds, crypto.randomUUID()],
    };
    const named = { live: fileIds, none: [], extra: [...fileIds, crypto.randomUUID()] };
    const fileKeys = Object.fromEntries(
      named[c.rekey.fileKeys ?? "live"].map((id) => [id, REWRAPPED]),
    );
    // A new read-only link in the new key's form for each of the clip's, or one fewer or more.
    const newLink = () => link("read", c.rekey.to === "plain" ? PLAIN_SECRET : SEALED_SECRET);
    const held = c.clip?.readLinks ?? 0;
    const linksSent = { "clip's": held, fewer: held - 1, extra: held + 1 };
    const links = Array.from({ length: linksSent[c.rekey.links ?? "clip's"] }, newLink);
    const rekeying = rekey(clipId, {
      links,
      burn: c.rekey.burnChanged ?? false,
      version: c.rekey.olderVersion ? 1 : Number(before?.version ?? 1),
      expectKeyId: keyNamed(c.clip, c.rekey.expects),
      expectSlotIds: slotsNamed[c.rekey.slots ?? "clip's"],
      ...(c.rekey.to === "plain" ? OFF : { fileKeys }),
    });
    if (c.outcome === "filesBlockEncryption") {
      await expect(rekeying).rejects.toMatchObject({ code: "PT409", hint: c.outcome });
      expect(isRefusalCode(c.outcome)).toBe(true);
    } else {
      expect((await rekeying).status).toBe(c.outcome);
    }
    if (c.outcome === "ok") {
      expect(await stateOf(clipId)).toMatchObject({
        key_id: c.rekey.to === "key" ? "key-2" : null,
        version: Number(before?.version) + 1,
      });
      await atCommit();
      return;
    }
    expect(await stateOf(clipId)).toEqual(before);
    expect(before ? await keySlotsOf(clipId) : []).toEqual(slots);
    expect(await keptRequest()).toBeUndefined();
  });

  it.each([
    [
      "a text without its CRDT state",
      { change: { content: "x", crdt_snapshot: null, last_save_id: null } },
    ],
    ["a change of another column", { change: { ...TEXT, burn_after_read: true } }],
    [
      "another column in place of the CRDT state",
      { change: { content: "x", burn_after_read: true, crdt_snapshot: null, last_save_id: null } },
    ],
    ["a key without its write proof", { proof: null }],
    ["a write proof without its key", { ...OFF, proof: NEW_PROOF_HASH }],
    ["slots with no key", { ...OFF, slots: [keySlot("link")] }],
    ["file keys with no key", { ...OFF, fileKeys: {} }],
    ["a key with no slot", { slots: [] }],
    ["a key with two passphrase slots", { slots: [keySlot("passphrase"), keySlot("passphrase")] }],
    ["a new write proof under the clip's key id", { keyId: "key-1" }],
    ["no slots named", { expectSlotIds: null }],
  ])("raises for %s, changing nothing", async (_case, r) => {
    const clipId = await createClipInSlots();
    const before = await stateOf(clipId);
    await expect(rekey(clipId, r)).rejects.toMatchObject({ code: "22023" });
    expect(await stateOf(clipId)).toEqual(before);
  });
});
