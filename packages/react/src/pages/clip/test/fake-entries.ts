import { MAX_PENDING_ENTRIES, MAX_PENDING_ENTRY_BYTES } from "@copypaste/core/limits";
import { textBytes } from "@copypaste/core/text-size";
import type * as SharedApi from "#/shared/api";
import {
  fakeLinkSecretsKey,
  fakeSealEntry,
  fakeSealSecret,
  fixtureEntryKey,
  rootOfKeyId,
} from "./fake-keys";
import { serverAnnounce } from "./fake-realtime";
import type { fakeServer } from "./fake-server";
import { world } from "./fake-world";

const ENTRIES_CHANGED = { event: "entries-changed", payload: {} } as const;

/**
 * The entry key pair the server keeps for the clip key `keyId`: the one a create or a rekey sent
 * with the key, else a fixture's (`fixtureEntryKey`).
 */
const entryKeyOf = (keyId: string) => world.entryKeys.get(keyId) ?? fixtureEntryKey(keyId);

/** The secret of the write-only link the tests' entries are sent by, unless they name another. */
export const SENDER_SECRET = "AbC_-9xyzXYZ0123456789";

/**
 * A write-only link whose secret is `secret`, as a clip under the key `keyId` (null: unencrypted)
 * keeps it: its secret as written, or sealed under the clip key's links' secrets key.
 */
export function writeLinkKept(
  keyId: string | null,
  secret = SENDER_SECRET,
  linkId = "77777777-7777-4777-8777-777777777777",
): SharedApi.ClipLink {
  if (keyId === null) return { linkId, kind: "write", secret, keyId };
  const label = { keyId, linkId, kind: "write" as const };
  const sealed = fakeSealSecret(fakeLinkSecretsKey(rootOfKeyId(keyId)), secret, label);
  return { linkId, kind: "write", secret: sealed, keyId };
}

/** Has the clip hold `entries`, as its table would: the clip counts them (`pendingEntries`). */
function holdEntries(entries: SharedApi.ClipEntry[]) {
  world.entries = entries;
  if (world.clip) world.clip = { ...world.clip, pendingEntries: entries.length };
}

/**
 * Whether the clip still holds exactly the entries `taken` names: that many up to the one named,
 * at least one, as `take_clip_entries` asks before it takes them.
 */
export function holdsEntries(taken: SharedApi.TakenEntries): boolean {
  const upTo = world.entries.filter((e) => e.seq <= taken.through);
  return taken.count >= 1 && upTo.length === taken.count;
}

/**
 * Takes the clip's entries `taken` names, as `take_clip_entries` does: only while it still holds
 * them (`holdsEntries`). False, taking none, otherwise.
 */
export function takeEntries(taken: SharedApi.TakenEntries): boolean {
  if (!holdsEntries(taken)) return false;
  holdEntries(world.entries.filter((e) => e.seq > taken.through));
  return true;
}

/**
 * Sends `text` into the clip as the holder of the write-only link `by` (its secret) does
 * (`sendEntryByLink`): as written to an unencrypted clip, sealed to an encrypted one's entry
 * public key with the link's secret; kept apart from the text, moving no version, and announced.
 * Whether the clip holds that link is not asked: a test sends as a server would, by a link's
 * secret it made up, by naming one the clip doesn't hold. Returns false, keeping nothing, once
 * the clip holds as many as it may, or the entry would take them past their bytes as stored
 * (`send_clip_entry_as_authorized`; `world.entryRoom`, else the protocol's limits).
 */
export function sendEntryByLink(text: string, by = SENDER_SECRET): boolean {
  const clip = world.clip;
  if (!clip) throw new Error("The fake server holds no clip to send into");
  const { keyId } = clip;
  const entry = keyId === null ? text : fakeSealEntry(entryKeyOf(keyId).publicKey, text, keyId, by);
  const room = world.entryRoom ?? { entries: MAX_PENDING_ENTRIES, bytes: MAX_PENDING_ENTRY_BYTES };
  const bytes = [...world.entries.map((e) => e.entry), entry].reduce(
    (sum, e) => sum + textBytes(e),
    0,
  );
  if (world.entries.length + 1 > room.entries || bytes > room.bytes) return false;
  holdEntries([...world.entries, { seq: ++world.entrySeq, keyId, entry }]);
  serverAnnounce(ENTRIES_CHANGED);
  return true;
}

/** A clip's entries by its name, backed by `world`, as the server's routes take them. */
export function fakeEntries(
  server: ReturnType<typeof fakeServer>,
  ApiError: typeof SharedApi.ApiError,
) {
  const { current, refuse, assertSameClip, assertCan } = server;
  return {
    // Like `listClipEntries`: to one that may edit the clip, with what opens them and its links.
    entries: async (): Promise<SharedApi.ClipEntriesResponse> => {
      world.entryLists++;
      if (world.failEntries) throw new ApiError(0, "offline");
      const clip = current();
      assertCan("edit");
      const { keyId } = clip;
      return {
        entryKey: keyId === null ? null : { keyId, ...entryKeyOf(keyId) },
        entries: world.entries,
        links: world.links,
      };
    },
    // Like `dropClipEntries`: the entries named, from the clip it was asked of, while it still
    // holds exactly those; announced.
    dropEntries: async (ref: SharedApi.ClipRef, taken: SharedApi.TakenEntries) => {
      current();
      assertSameClip(ref);
      assertCan("edit");
      world.entryDrops.push(taken);
      if (!takeEntries(taken)) throw refuse("entriesChanged");
      serverAnnounce(ENTRIES_CHANGED);
      return { pendingEntries: world.entries.length };
    },
  };
}
