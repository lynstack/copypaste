// The files this device sent straight to, or took from, another device on a clip, kept in this
// browser for the clip they were sent on: their names, sizes, the other device and how each
// ended, never their bytes. An encrypted clip's are sealed under its key, as its text is, so
// what storage holds names no file a reader of it could read.

import { decryptBytes, encryptBytes } from "@copypaste/crypto/cipher";
import * as v from "valibot";
import {
  clipStorageKey,
  clipStorageKeyPrefix,
  fromBase64,
  serverNow,
  toBase64,
} from "#/shared/lib";

/** How many transfers a clip's history keeps, the newest. */
export const MAX_HISTORY = 50;

const Item = v.object({
  id: v.string(),
  role: v.picklist(["sending", "receiving"]),
  name: v.string(),
  size: v.number(),
  /** The other device's name, as this one showed it. */
  peer: v.string(),
  /** When it ended, epoch ms. */
  at: v.number(),
  /** `done`, or why it ended (`TransferEnd`). */
  outcome: v.string(),
});
/** One transfer that ended, as the history keeps it. */
export type HistoryItem = v.InferOutput<typeof Item>;

/** The format of what is stored, so a later one can be told apart; any other is dropped. */
const FORMAT = 1;
const Stored = v.object({
  v: v.literal(FORMAT),
  /** The clip it is for, by its `createdAt`: another clip under the name starts afresh. */
  clip: v.string(),
  /** When it goes, epoch ms on the server's clock (`HistoryClip.until`). */
  until: v.number(),
  /** The id of the key the items are sealed under; null for an unencrypted clip's. */
  keyId: v.nullable(v.string()),
  items: v.string(),
});

/** The clip a history is for, and the key that seals it. */
export type HistoryClip = {
  slug: string;
  createdAt: string;
  /**
   * When its history goes, epoch ms on the server's clock (`serverNow`): the clip's expiry, or
   * for a clip kept while in use, as long after it was last shown as such a clip lasts; null
   * while neither is known, when nothing is kept.
   */
  until: number | null;
  encrypted: boolean;
  /** The key this tab holds for an encrypted clip; null: none, or an unencrypted clip. */
  key: { keyId: string; key: CryptoKey } | null;
};

const storageKey = (slug: string) => clipStorageKey("transfers", slug);
const aadOf = (clip: HistoryClip) =>
  new TextEncoder().encode(`copypaste transfers ${clip.createdAt}`);
/** An encrypted clip's history is kept only under its key, which a locked tab doesn't hold. */
const sealable = (clip: HistoryClip) => !clip.encrypted || clip.key !== null;

/** Removes every history kept that went by `now`, whatever clip it is for, or is unreadable. */
function sweep(now: number) {
  const prefix = clipStorageKeyPrefix("transfers");
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  for (const key of keys) {
    if (key === null || !key.startsWith(prefix)) continue;
    const stored = v.safeParse(Stored, parsedJson(localStorage.getItem(key)));
    const until = stored.success ? stored.output.until : 0;
    if (until <= now) localStorage.removeItem(key);
  }
}

function parsedJson(raw: string | null): unknown {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Whether what is kept under `clip`'s name is a newer clip's: a tab still on an older clip under
 * the name must neither remove it nor write over it.
 */
const newerThan = (stored: v.InferOutput<typeof Stored>, clip: HistoryClip) =>
  Date.parse(stored.clip) > Date.parse(clip.createdAt);

/** What is kept under the clip `slug`'s name; null where nothing readable is. */
function storedFor(slug: string) {
  const stored = v.safeParse(Stored, parsedJson(localStorage.getItem(storageKey(slug))));
  return stored.success ? stored.output : null;
}

/**
 * The history kept for `clip`, having removed every history that went by `now` (`sweep`, on the
 * server's clock, as `until` is); empty where
 * none is, where it is an older clip's, which it removes, or a newer one's, which it keeps, or
 * where this tab can't open it: sealed under another key, kept for a tab that holds it, or the
 * clip encrypted and its key not held here. Storage unavailable reads as empty.
 */
export async function loadHistory(clip: HistoryClip, now = serverNow()): Promise<HistoryItem[]> {
  try {
    sweep(now);
    const raw = localStorage.getItem(storageKey(clip.slug));
    if (raw === null || !sealable(clip)) return [];
    const stored = v.parse(Stored, JSON.parse(raw));
    if (stored.clip !== clip.createdAt) {
      if (!newerThan(stored, clip)) clearHistory(clip.slug);
      return [];
    }
    if (stored.keyId !== (clip.key?.keyId ?? null)) return [];
    const json = clip.key
      ? new TextDecoder().decode(
          await decryptBytes(clip.key.key, fromBase64(stored.items), aadOf(clip)),
        )
      : stored.items;
    return v.parse(v.array(Item), JSON.parse(json));
  } catch {
    clearHistory(clip.slug);
    return [];
  }
}

/**
 * Keeps `items` (the newest `MAX_HISTORY`) as `clip`'s history, until `clip.until`, and resolves
 * whether it did: not where storage fails, where the clip is encrypted and this tab doesn't hold
 * its key, where a newer clip under the name has a history kept, or, for items, where
 * `clip.until` isn't known yet. None removes it.
 */
async function saveHistory(clip: HistoryClip, items: readonly HistoryItem[]): Promise<boolean> {
  try {
    if (!sealable(clip)) return false;
    const newerKept = () => {
      const kept = storedFor(clip.slug);
      return kept !== null && newerThan(kept, clip);
    };
    if (items.length === 0) {
      if (newerKept()) return false;
      clearHistory(clip.slug);
      return true;
    }
    const until = clip.until;
    if (until === null) return false;
    const json = JSON.stringify(items.slice(-MAX_HISTORY));
    const sealed = clip.key
      ? toBase64(await encryptBytes(clip.key.key, new TextEncoder().encode(json), aadOf(clip)))
      : json;
    const stored = {
      v: FORMAT,
      clip: clip.createdAt,
      until,
      keyId: clip.key?.keyId ?? null,
      items: sealed,
    };
    if (newerKept()) return false;
    localStorage.setItem(storageKey(clip.slug), JSON.stringify(stored));
    return true;
  } catch {
    // Full or unavailable: the history lives in this tab alone.
    return false;
  }
}

/**
 * Keeps `change` of the history kept for `clip` as its history (`saveHistory`), and resolves
 * whether it did; a change to null leaves it as it is, and resolves false. The tabs of this
 * browser change one clip name's history one after another (Web Locks), so none writes over what
 * another kept meanwhile.
 */
export function updateHistory(
  clip: HistoryClip,
  change: (kept: HistoryItem[]) => HistoryItem[] | null,
  now = serverNow(),
): Promise<boolean> {
  // Named as stored, by a hash: a lock's name names no clip either.
  return navigator.locks.request(storageKey(clip.slug), async () => {
    const items = change(await loadHistory(clip, now));
    return items !== null && saveHistory(clip, items);
  });
}

/** Forgets the history kept for the clip `slug`, whatever clip it is for. */
function clearHistory(slug: string) {
  try {
    localStorage.removeItem(storageKey(slug));
  } catch {
    // Unavailable: nothing was kept.
  }
}

/**
 * Calls `changed` each time another tab of this browser changes the history kept for the clip
 * `slug`; the function returned stops.
 */
export function watchHistory(slug: string, changed: () => void): () => void {
  const key = storageKey(slug);
  // `storage` fires in the other tabs alone; a null key: storage was cleared.
  const onStorage = (e: StorageEvent) => {
    if (e.key === key || e.key === null) changed();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
