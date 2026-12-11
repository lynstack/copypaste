import { SEALED_LINK_SECRET_LENGTH } from "@copypaste/core/limits";
import type { DbDriver } from "@copypaste/db/driver";
import type { ClipKeySlotRow, WholeClip } from "@copypaste/db/rows";
import {
  ADD_SLOT_CASES,
  type KeyWriteClip,
  LINK_SLOT,
  PASSPHRASE_SLOT,
  REKEY_CASES,
  SAVE_CASE,
} from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it } from "vitest";
import { newKeySlot } from "./key-slots.ts";
import { clipRow, IN_SLOTS, pendingFileRow, SLOT_ROWS } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { keyDoubles } from "./test/key-doubles.ts";

// The route tests' doubles of the key writes (`test/key-doubles.ts`) by the cases the SQL tests
// run on `add_key_slot_as_authorized` and `rekey_clip_as_authorized`, so neither can drift.

const db: DbDriver = { call: () => Promise.reject(new Error("The doubles take no driver")) };
const KEY = "88888888-8888-4888-8888-888888888888";
const [PASSPHRASE_ROW, LINK_ROW] = [defined(SLOT_ROWS[0]), defined(SLOT_ROWS[1])];

beforeEach(resetWorld);

/** The clip a case finds, under `SAVE_CASE.keyId` unless unencrypted, as the world holds it. */
function rowOf(clip: KeyWriteClip): WholeClip {
  const links = Array.from({ length: clip.linkSlots ?? 0 }, (_, i): ClipKeySlotRow => ({
    ...LINK_ROW,
    slot_id: `66666666-6666-4666-8666-${String(i).padStart(12, "0")}`,
  }));
  const keyed = {
    plain: {},
    encrypted: {
      ...IN_SLOTS,
      clip_key_slots: [...(clip.passphraseSlot === false ? [] : [PASSPHRASE_ROW]), ...links],
    },
  };
  return clipRow({
    ...keyed[clip.keyed],
    version: clip.movedOn ? 2 : 1,
    expires_at: clip.expired ? "2000-01-01T00:00:00.000Z" : "2099-01-01T00:00:00.000Z",
    clip_files: Array.from({ length: clip.files ?? 0 }, (_, i) =>
      pendingFileRow({ id: `22222222-2222-4222-8222-${String(i).padStart(12, "0")}` }),
    ),
    clip_links: Array.from({ length: clip.readLinks ?? 0 }, (_, i) => ({
      link_id: `77777777-7777-4777-8777-${String(i).padStart(12, "0")}`,
      kind: "read" as const,
      secret: clip.keyed === "plain" ? "AbC_-9xyzXYZ0123456789" : SEALED_SECRET,
      key_id: clip.keyed === "plain" ? null : SAVE_CASE.keyId,
    })),
  });
}

/** A read-only link's secret sealed, as an encrypted clip keeps it. */
const SEALED_SECRET = `${"B".repeat(SEALED_LINK_SECRET_LENGTH - 2)}==`;

/** The key a case's write names: the clip's own (none if unencrypted), another, or none. */
function keyNamed(clip: KeyWriteClip | null, expects: "clip's" | "other" | "none" = "clip's") {
  if (expects === "other") return SAVE_CASE.newKeyId;
  return expects === "none" || clip?.keyed === "plain" ? null : SAVE_CASE.keyId;
}

/** The clip a write was authorized against: the one found, its burn-after-read as read. */
const authorized = (burnChanged = false) => ({
  id: clipRow().id,
  burn_after_read: burnChanged,
  key_id: world.current?.key_id ?? null,
});

describe("the key writes' doubles by the add-slot cases", () => {
  // The world keeps only live records: an expired one's is the SQL tests' (`expires_at`).
  const cases = ADD_SLOT_CASES.filter((c) => c.add.record !== "expired");

  it.each(cases)("answers $when: $outcome", async (c) => {
    world.current = c.clip && rowOf(c.clip);
    const recordOf = {
      kept: clipRow().id,
      anotherClip: "another clip",
      otherWrite: clipRow().id,
      expired: clipRow().id,
    };
    if (c.add.record)
      world.applied.set(KEY, {
        clipId: recordOf[c.add.record],
        kind: c.add.record === "otherWrite" ? "save" : "add_key_slot",
        version: 1,
        answer: null,
      });
    const taken = world.current?.clip_key_slots[0]?.slot_id;
    const slot = c.add.kind === "passphrase" ? PASSPHRASE_SLOT : LINK_SLOT;
    const added = {
      ...newKeySlot(slot),
      slot_id: c.add.idTaken && taken ? taken : "99999999-9999-4999-8999-999999999999",
    };
    const before = world.current;
    const answer = await keyDoubles.addKeySlotAsAuthorized(
      db,
      authorized(c.add.burnChanged),
      // A slot always names the key it wraps: another than none.
      keyNamed(c.clip, c.add.expects) ?? SAVE_CASE.newKeyId,
      added,
      KEY,
    );
    expect(answer.status).toBe(c.outcome);
    if (c.outcome !== "ok") expect(world.current).toEqual(before);
  });
});

describe("the key writes' doubles by the rekey cases", () => {
  /** The slots a rekey names: the clip's, without its last (added since), or one more. */
  const slotsNamed = (slots: "clip's" | "fewer" | "extra" = "clip's") => {
    const ids = (world.current?.clip_key_slots ?? []).map((s) => s.slot_id);
    const named = {
      "clip's": ids,
      fewer: ids.slice(0, -1),
      extra: [...ids, "44444444-4444-4444-8444-444444444444"],
    };
    return named[slots];
  };

  it.each(REKEY_CASES)("answers $when: $outcome", async (c) => {
    world.current = c.clip && rowOf(c.clip);
    const before = world.current;
    const live = (before?.clip_files ?? []).map((f) => f.id);
    const named = { live, none: [], extra: [...live, "33333333-3333-4333-8333-333333333333"] };
    const fileKeys = Object.fromEntries(
      named[c.rekey.fileKeys ?? "live"].map((id) => [id, SAVE_CASE.wrappedKey]),
    );
    const newKey =
      c.rekey.to === "plain"
        ? null
        : {
            keyId: "bmV3ZXJrZXluZXdlcmtleW5ldw==",
            writeProofHash: "f".repeat(64),
            slots: [newKeySlot(LINK_SLOT)],
            fileKeys,
            entryKey: {
              public_key: SAVE_CASE.entryKey.publicKey,
              private_key: SAVE_CASE.entryKey.wrappedPrivateKey,
            },
          };
    const text = { content: "x", crdt_state: null, crdt_snapshot: null, last_save_id: null };
    // A new read-only link in the new key's form for each of the clip's, or one fewer or more.
    const held = c.clip?.readLinks ?? 0;
    const linksSent = { "clip's": held, fewer: held - 1, extra: held + 1 };
    const keyed = c.rekey.to === "key";
    const links = Array.from({ length: linksSent[c.rekey.links ?? "clip's"] }, (_, i) => ({
      kind: "read" as const,
      link_id: `66666666-6666-4666-8666-${String(i).padStart(12, "0")}`,
      token_hash: String(i).repeat(64),
      secret: keyed ? SEALED_SECRET : "AbC_-9xyzXYZ0123456789",
      read_slot: keyed ? `${"C".repeat(78)}==` : null,
      entry_key_mac: null,
    }));
    const answer = await keyDoubles.rekeyClipAsAuthorized(
      db,
      {
        ...authorized(c.rekey.burnChanged),
        version: c.rekey.olderVersion ? 1 : (before?.version ?? 1),
      },
      { keyId: keyNamed(c.clip, c.rekey.expects), slotIds: slotsNamed(c.rekey.slots) },
      text,
      newKey,
      links,
      KEY,
      null,
    );
    expect(answer.status === "refused" ? answer.code : answer.status).toBe(c.outcome);
    if (c.outcome !== "ok") expect(world.current).toEqual(before);
  });
});
