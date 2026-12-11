import { isExpired } from "@copypaste/core/expiry";
import { CLIP_ROW_BYTES } from "@copypaste/core/limits";
import type { DbDriver } from "@copypaste/db/driver";
import type * as DbModule from "@copypaste/db/queries";
import type {
  AddressBudget,
  AppendResult,
  TakenEntries,
  WholeSaveBudget,
} from "@copypaste/db/queries";
import { clipRow, slotRows } from "./clip-fixtures.ts";
import { metaOf, withLoadedFiles } from "./clip-read-shapes.ts";
import {
  keepWhileUsed,
  locked,
  moveOn,
  runBeforeWrite,
  spend,
  spendOnWholeSave,
  storedBytes,
  world,
  type ClipChanged,
} from "./clip-route-state.ts";
import { holdEntries, takeEntries } from "./entry-doubles.ts";

/** What the `clips` table fills in on an insert that leaves a column out. */
const INSERT_DEFAULTS = {
  content: "",
  crdt_state: null,
  crdt_snapshot: null,
  last_save_id: null,
  encrypted: false,
  key_id: null,
  burn_after_read: false,
  expires_at: null,
  kept_while_used: false,
  snapshot_version: 0,
  burn_version: 0,
  expiry_version: 0,
} satisfies Partial<ClipChanged>;

/** The doubles of the writes of a clip's text, reading and recording `world` as `dbDoubles` do. */
export const saveDoubles = {
  appendClipUpdateAsAuthorized: async (
    _db: DbDriver,
    clip: { id: string; burn_after_read: boolean },
    append: { update: string; entries: TakenEntries | null },
    budget: AddressBudget,
  ): Promise<AppendResult> => {
    runBeforeWrite();
    world.appends.push({ clip, append });
    const row = locked(clip);
    if (typeof row === "string") return { status: row };
    const scripted = world.appendResults.shift();
    if (scripted) return scripted;
    // Like `append_clip_update_as_authorized`: the entries its update merges taken as it is
    // stored, or nothing stored; the update's bytes spent from the address's budget, or nothing
    // stored nor taken; then the clip without its text, with its files.
    const entriesBefore = world.entries;
    if (append.entries && !takeEntries(append.entries)) return { status: "entriesChanged" };
    const refusal = spend(budget, "clips", storedBytes(append.update));
    if (refusal) {
      holdEntries(entriesBefore);
      return refusal;
    }
    // As the take left it: the clip holds fewer entries.
    const moved = moveOn(world.current ?? row);
    const answered = { ...metaOf(moved), clip_files: withLoadedFiles(moved).clip_files };
    return { status: "ok", clip: answered, missed: [], log: { updates: 1, bytes: 4 } };
  },
  // Like `create_clip`: "taken" while the name holds a clip (its unique slug); refused as
  // "siteFull" in a database of `maxDatabaseBytes` or more, and past its address's budget for
  // what it stores and its row; otherwise the row as the table's defaults complete it, its slots
  // stored under its key id (`insert_key_slots`), returned alone, without the file, slot and
  // update rows a clip read joins, its key kept with it.
  createClip: async (
    ...[, values, key, room]: Parameters<typeof DbModule.createClip>
  ): Promise<DbModule.CreateResult> => {
    runBeforeWrite();
    world.inserts.push(values);
    if (world.current) return { status: "taken" };
    if (room.maxDatabaseBytes !== null && world.databaseBytes >= room.maxDatabaseBytes) {
      const reason = "The database is as large as it may get";
      return { status: "refused", reason, code: "siteFull" };
    }
    const stored =
      CLIP_ROW_BYTES +
      storedBytes(values.content) +
      storedBytes(values.crdt_state) +
      storedBytes(values.crdt_snapshot);
    const refusal = spend(room.budget, "clips", stored);
    if (refusal) return refusal;
    const now = new Date().toISOString();
    const { key_slots: slots, entry_key: entryKey, ...columns } = values;
    const sent = Object.fromEntries(Object.entries(columns).filter(([, v]) => v !== undefined));
    const keyId = values.key_id ?? "";
    world.current = keepWhileUsed({
      ...clipRow(),
      ...INSERT_DEFAULTS,
      ...sent,
      entry_public_key: entryKey?.public_key ?? null,
      version: 1,
      created_at: now,
      updated_at: now,
      clip_files: [],
      clip_key_slots: slotRows(slots ?? [], keyId, now),
      clip_updates: [],
    });
    if (key !== null)
      world.applied.set(key, {
        clipId: world.current.id,
        kind: "create",
        version: 1,
        answer: null,
      });
    const {
      clip_files: _files,
      clip_key_slots: _slots,
      clip_updates: _updates,
      ...row
    } = world.current;
    return { status: "ok", clip: row };
  },
  // `update_clip_at_version` for a change that stores no text, which spends from no budget.
  updateClipAtVersion: async (
    db: DbDriver,
    clip: { id: string; version: number },
    change: object,
    request: DbModule.UpdateRequest | null,
  ) => {
    const result = await saveDoubles.updateClipWithinBudget(db, clip, change, request, null);
    if (result.status === "refused") throw new Error("A change with no budget is never refused");
    return result;
  },
  // Like `update_clip_at_version`: commits only on the clip it read, at the version it read, still
  // live (`lock_live_clip`), what it adds to the clip and writes of it spent from its address's
  // budgets first (`spendOnWholeSave`), its request kept with the version it moved the clip to.
  updateClipWithinBudget: async (
    _db: DbDriver,
    clip: { id: string; version: number },
    change: object,
    request: DbModule.UpdateRequest | null,
    budget: WholeSaveBudget,
  ) => {
    runBeforeWrite();
    world.updates.push({ ...change, version: clip.version + 1 });
    world.updateFilters.push({ id: clip.id, version: clip.version });
    const { current } = world;
    if (
      current?.id !== clip.id ||
      current.version !== clip.version ||
      isExpired(current.expires_at)
    ) {
      return { status: "notAtVersion" as const };
    }
    const refusal = spendOnWholeSave(budget, current, change);
    if (refusal) return refusal;
    const moved = moveOn(current, change);
    if (request !== null)
      world.applied.set(request.key, {
        clipId: clip.id,
        kind: request.kind,
        version: moved.version,
        answer: null,
      });
    return { status: "ok" as const, clip: metaOf(moved) };
  },
};
