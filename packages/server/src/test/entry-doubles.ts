import type * as DbModule from "@copypaste/db/queries";
import type {
  ClipEntries,
  DropClipEntriesResult,
  SendClipEntryResult,
  TakenEntries,
} from "@copypaste/db/queries";
import { channelSubjectOf } from "./clip-read-shapes.ts";
import {
  locked,
  lockedUnderKey,
  runBeforeWrite,
  spend,
  storedBytes,
  world,
} from "./clip-route-state.ts";

/** Has the clip hold `entries`, as its table would: its row counts them (`pending_entries`). */
export function holdEntries(entries: typeof world.entries) {
  world.entries = entries;
  if (world.current) world.current = { ...world.current, pending_entries: entries.length };
}

/**
 * Takes the clip's entries `taken` names, as `take_clip_entries` does: only while it still holds
 * exactly that many up to the one named, at least one. False, taking none, otherwise.
 */
export function takeEntries(taken: TakenEntries): boolean {
  const upTo = world.entries.filter((e) => e.seq <= taken.through);
  if (taken.count < 1 || upTo.length !== taken.count) return false;
  holdEntries(world.entries.filter((e) => e.seq > taken.through));
  return true;
}

/** The doubles of a clip's entry reads and writes, reading and recording `world`. */
export const entryDoubles = {
  // Like `send_clip_entry_as_authorized`, in its order: gone or changed (`locked`, or the clip no
  // longer holding the write-only link), "encryption" under another key than the entry's,
  // "replayed" while the clip holds the record of its key, "full" at `maxEntries` or past
  // `maxBytes` as stored; "ok" keeps the entry under the clip's key, moving no version, its key
  // kept with the entry's seq, with the clip's name and the clip as it is (`announce_on`).
  sendClipEntryAsAuthorized: async (
    ...[, clip, sent, key, budget]: Parameters<typeof DbModule.sendClipEntryAsAuthorized>
  ): Promise<SendClipEntryResult> => {
    runBeforeWrite();
    world.authorized.push({ write: "sendEntry", burn: clip.burn_after_read, key });
    const row = locked(clip);
    if (typeof row === "string") return { status: row };
    const held = row.clip_links.some((l) => l.link_id === sent.linkId && l.kind === "write");
    if (!held) return { status: "changed" };
    if (row.key_id !== sent.keyId) return { status: "encryption" };
    const applied = key === null ? undefined : world.applied.get(key);
    if (applied?.clipId === row.id && applied.kind === "send_entry") {
      return { status: "replayed" };
    }
    const bytes = world.entries.reduce((sum, e) => sum + Buffer.byteLength(e.entry), 0);
    const full =
      world.entries.length + 1 > sent.maxEntries ||
      bytes + Buffer.byteLength(sent.entry) > sent.maxBytes;
    if (full) return { status: "full" };
    // As the function spends the entry's bytes before it stores it.
    const refusal = spend(budget, "clips", storedBytes(sent.entry));
    if (refusal) return refusal;
    const seq = ++world.entrySeq;
    holdEntries([...world.entries, { seq, key_id: row.key_id, entry: sent.entry }]);
    if (key !== null) {
      world.applied.set(key, {
        clipId: row.id,
        kind: "send_entry",
        version: row.version,
        answer: { entry: seq },
      });
    }
    return { status: "ok", seq, slug: row.slug, announce_on: channelSubjectOf(row) };
  },
  // Like `find_clip_entries`: an encrypted clip's key id and entry key pair, its entries,
  // oldest first, and its links; null once the clip is gone, as a delete committed since the
  // route read it (`beforeWrite`, here before a read) leaves it.
  findClipEntries: async (
    ...[, clipId]: Parameters<typeof DbModule.findClipEntries>
  ): Promise<ClipEntries | null> => {
    runBeforeWrite();
    const clip = world.current;
    if (clip?.id !== clipId) return null;
    const { key_id, entry_public_key: public_key } = clip;
    const keyed = key_id !== null && public_key !== null;
    return {
      entry_key: keyed ? { key_id, public_key, private_key: world.entryPrivateKey } : null,
      entries: world.entries,
      links: clip.clip_links,
    };
  },
  // Like `drop_clip_entries_as_authorized`: gone or changed (`lockedUnderKey`), "entriesChanged"
  // unless the clip still holds exactly the entries named (`takeEntries`), else "ok" with how many
  // it still holds, its version as it was.
  dropClipEntriesAsAuthorized: async (
    ...[, clip, taken]: Parameters<typeof DbModule.dropClipEntriesAsAuthorized>
  ): Promise<DropClipEntriesResult> => {
    runBeforeWrite();
    world.authorized.push({ write: "dropEntries", burn: clip.burn_after_read, key: null });
    const row = lockedUnderKey(clip);
    if (typeof row === "string") return { status: row };
    if (!takeEntries(taken)) return { status: "entriesChanged" };
    return {
      status: "ok",
      pending_entries: world.entries.length,
      announce_on: channelSubjectOf(row),
    };
  },
};
