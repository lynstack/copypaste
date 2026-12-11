import { isLiveFile } from "@copypaste/core/files";
import { MAX_SLOTS_OF_KIND } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import type { AddKeySlotResult, AppliedRequestKind, RekeyResult } from "@copypaste/db/queries";
import { slotRows } from "./clip-fixtures.ts";
import { metaOf } from "./clip-read-shapes.ts";
import { changeGrowth, locked, moveOn, runBeforeWrite, spend, world } from "./clip-route-state.ts";

/** Keeps `key` with the change that moved the clip `clipId` to `version`, as the writes do. */
function keep(key: string | null, clipId: string, kind: AppliedRequestKind, version: number) {
  if (key !== null) world.applied.set(key, { clipId, kind, version, answer: null });
}

/** The doubles of a clip's key writes, reading and recording `world` as `dbDoubles` do. */
export const keyDoubles = {
  // Like `add_key_slot_as_authorized`, in its order: gone or changed (`locked`), "replayed" while
  // the clip holds the record of a slot added under its key, "encryption" unless encrypted under
  // `expectKeyId`,
  // "slotTaken" for a slot id the clip has, "full" past MAX_SLOTS_OF_KIND's slots of its kind;
  // "ok" adds the slot under the clip's key and moves its version on, its key kept with it.
  addKeySlotAsAuthorized: async (
    ...[, clip, expectKeyId, slot, key]: Parameters<typeof DbModule.addKeySlotAsAuthorized>
  ): Promise<AddKeySlotResult> => {
    runBeforeWrite();
    world.authorized.push({ write: "addKeySlot", burn: clip.burn_after_read, key });
    const row = locked(clip);
    if (typeof row === "string") return { status: row };
    const applied = key === null ? undefined : world.applied.get(key);
    if (applied?.clipId === row.id && applied.kind === "add_key_slot") {
      return { status: "replayed" };
    }
    if (row.key_id === null || row.key_id !== expectKeyId) {
      return { status: "encryption" };
    }
    const slots = row.clip_key_slots;
    if (slots.some((s) => s.slot_id === slot.slot_id)) return { status: "slotTaken" };
    const held = slots.filter((s) => s.kind === slot.kind).length;
    if (held >= MAX_SLOTS_OF_KIND[slot.kind]) return { status: "full" };
    const added = slotRows([slot], expectKeyId, new Date().toISOString(), slots);
    const moved = moveOn(row, { clip_key_slots: [...slots, ...added] });
    keep(key, row.id, "add_key_slot", moved.version);
    return { status: "ok", clip: metaOf(moved) };
  },
  // Like `rekey_clip_as_authorized`, in its order: gone or changed (`locked`), "encryption" unless
  // under `expected.keyId`, "slotsChanged" unless with exactly the slots `expected.slotIds`
  // names, "stale" off the version it was checked at, "linksChanged" unless `links` replaces
  // exactly the kinds of link the clip holds, "filesChanged" unless a new key's file keys name
  // exactly the live files, "entriesPending" while it holds entries; then the encryption
  // trigger's refusal of live files where the clip's
  // encryption is turned on or off. "ok" deletes the file rows no longer live, takes the whole
  // text, replaces the slots and the links (each given an id, its read slot kept), wraps each live
  // file's key again and moves the version on once, its key kept with it.
  rekeyClipAsAuthorized: async (
    ...[, clip, expected, text, newKey, links, key, budget]: Parameters<
      typeof DbModule.rekeyClipAsAuthorized
    >
  ): Promise<RekeyResult> => {
    runBeforeWrite();
    world.authorized.push({ write: "rekey", burn: clip.burn_after_read, key });
    const row = locked(clip);
    if (typeof row === "string") return { status: row };
    if (row.key_id !== expected.keyId) return { status: "encryption" };
    const slotIds = row.clip_key_slots.map((s) => s.slot_id).sort();
    if (slotIds.join() !== [...expected.slotIds].sort().join()) return { status: "slotsChanged" };
    if (row.version !== clip.version) return { status: "stale" };
    const kindsOf = (kinds: readonly { kind: string }[]) =>
      kinds
        .map((l) => l.kind)
        .sort()
        .join();
    if (kindsOf(row.clip_links) !== kindsOf(links)) return { status: "linksChanged" };
    const live = row.clip_files.filter((f) => isLiveFile(f));
    const named = Object.keys(newKey?.fileKeys ?? {}).sort();
    const liveIds = live.map((f) => f.id).sort();
    if (newKey && named.join() !== liveIds.join()) return { status: "filesChanged" };
    if (row.pending_entries > 0) return { status: "entriesPending" };
    // As its text is written through `update_clip_at_version`, which spends what it adds, before
    // the clip's key changes: the trigger that refuses the change then undoes the spend too.
    const spentBefore = new Map(world.spent);
    const refusal = spend(
      budget,
      "clips",
      changeGrowth(row, { ...text, snapshot_version: row.version + 1 }),
    );
    if (refusal) return refusal;
    if (row.encrypted !== (newKey !== null) && live.length > 0) {
      world.spent = spentBefore;
      const reason = "Remove attached files before changing encryption";
      return { status: "refused", reason, code: "filesBlockEncryption" };
    }
    const now = new Date().toISOString();
    const moved = moveOn(row, {
      ...text,
      snapshot_version: row.version + 1,
      encrypted: newKey !== null,
      key_id: newKey?.keyId ?? null,
      write_proof_hash: newKey?.writeProofHash ?? null,
      entry_public_key: newKey?.entryKey.public_key ?? null,
      clip_key_slots: slotRows(newKey?.slots ?? [], newKey?.keyId ?? "", now, row.clip_key_slots),
      clip_files: live.map((f) => ({
        ...f,
        key_id: newKey?.keyId ?? null,
        wrapped_key: newKey?.fileKeys[f.id] ?? null,
      })),
      clip_updates: [],
    });
    // Its links went with its key (`moveOn`, as `clips_drop_links`): each replaced after.
    const given = links.map(({ link_id, ...link }) => {
      world.linkTokens.set(link.token_hash, link_id);
      if (link.read_slot !== null) world.readSlots.set(link_id, link.read_slot);
      if (link.entry_key_mac !== null) world.entryKeyMacs.set(link_id, link.entry_key_mac);
      return { link_id, kind: link.kind, secret: link.secret, key_id: newKey?.keyId ?? null };
    });
    const rekeyed = { ...moved, clip_links: given };
    world.current = rekeyed;
    keep(key, row.id, "rekey", rekeyed.version);
    return { status: "ok", clip: metaOf(rekeyed) };
  },
};
