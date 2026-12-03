// A tab's unsaved text, kept in its sessionStorage while the page is hidden (`DraftKeeper`).
// Storage may be unavailable or full; the text then lives in memory alone.

import * as v from "valibot";
import type { ClipKeyLock } from "#/entities/clip";
import { KeySlot } from "#/shared/api";
import { clipStorageKey, fromBase64, isRecord, randomUuid, toBase64 } from "#/shared/lib";
import type { DraftDoc } from "./clip-text.types";

/** The format of what is stored, so a later one can be told apart; any other is ignored. */
export const FORMAT = 1;

/** The sessionStorage key the drafts of the clip `slug` are kept under. */
export const storageKeyFor = (slug: string) => clipStorageKey("unsaved", slug);

let page: string | null = null;
/** This page load. Its own drafts are still in memory, so only a later load takes them. */
const thisPage = () => (page ??= randomUuid());

/** What one draft holds: rescued text offered to copy, or a doc with unsaved text to merge back. */
export type DraftItem = { words: string } | { doc: DraftDoc };

/**
 * A draft as kept: its item as plaintext, or sealed under the clip key `lock` names
 * (`ClipKeyLock`): its id, and a copy of its slots, which a passphrase, a secret link's secret or
 * a slot key the tab holds opens again, though the clip has a new key since. Neither secret is
 * kept beside it.
 */
export type Draft = { lock: null; item: DraftItem } | { lock: ClipKeyLock; sealed: string };

/** A draft sealed under a key. */
export type SealedDraft = Extract<Draft, { lock: ClipKeyLock }>;

type StoredDoc = { text: string; state: string; createdAt: string | null; base: string | null };
type StoredItem = { words: string } | { doc: StoredDoc };
type StoredDraft = { lock: null; item: StoredItem } | { lock: ClipKeyLock; sealed: string };
/** The drafts one keeper wrote, and the page load it belongs to. */
type Kept = { page: string; drafts: StoredDraft[] };
/** What is stored under `storageKeyFor`: each keeper's drafts, by its id. */
export type Stored = { v: typeof FORMAT; kept: Record<string, Kept> };

/** `item` as JSON, the form a draft is sealed in. */
export function itemToJson(item: DraftItem): string {
  return JSON.stringify(toStoredItem(item));
}

/** The item `itemToJson` wrote; null for anything else. */
export function itemFromJson(json: string): DraftItem | null {
  try {
    return readItem(JSON.parse(json));
  } catch {
    return null;
  }
}

function toStoredItem(item: DraftItem): StoredItem {
  if ("words" in item) return { words: item.words };
  const { doc } = item;
  return { doc: { ...doc, state: toBase64(doc.state) } };
}

const toStored = (draft: Draft): StoredDraft =>
  draft.lock ? draft : { lock: null, item: toStoredItem(draft.item) };

function read(slug: string): Stored {
  const raw = sessionStorage.getItem(storageKeyFor(slug));
  const parsed: unknown = raw === null ? null : JSON.parse(raw);
  const known = isRecord(parsed) && parsed.v === FORMAT && isRecord(parsed.kept);
  return known ? (parsed as Stored) : { v: FORMAT, kept: {} };
}

function write(slug: string, stored: Stored) {
  if (Object.keys(stored.kept).length === 0) sessionStorage.removeItem(storageKeyFor(slug));
  else sessionStorage.setItem(storageKeyFor(slug), JSON.stringify(stored));
}

function readOrEmpty(slug: string): Stored {
  try {
    return read(slug);
  } catch {
    return { v: FORMAT, kept: {} };
  }
}

/** Keeps `drafts` under `id` on `slug`, in place of what it kept before; none drops them. */
function put(slug: string, id: string, kept: Kept | null) {
  const { [id]: _replaced, ...others } = readOrEmpty(slug).kept;
  write(slug, { v: FORMAT, kept: kept ? { ...others, [id]: kept } : others });
}

/**
 * An unencrypted doc kept as its text alone (a `words` item), to fit where its state doesn't: it
 * is offered to copy instead of merged.
 */
const withoutState = (draft: Draft): Draft =>
  draft.lock || "words" in draft.item
    ? draft
    : { lock: null, item: { words: draft.item.doc.text } };

/**
 * Keeps `drafts` in this tab as those of the keeper `id` on `slug`, replacing those it kept
 * before. When they don't fit, keeps each unencrypted doc's text alone instead (a `words` item,
 * offered to copy instead of merged); when nothing fits, drops them, so older ones are never
 * offered in their place.
 */
export function keepDrafts(slug: string, id: string, drafts: readonly Draft[]) {
  const at = thisPage();
  try {
    if (drafts.length === 0) return put(slug, id, null);
    try {
      put(slug, id, { page: at, drafts: drafts.map(toStored) });
    } catch {
      put(slug, id, { page: at, drafts: drafts.map(withoutState).map(toStored) });
    }
  } catch {
    try {
      put(slug, id, null);
    } catch {
      // Unavailable.
    }
  }
}

/** Who keeps a draft taken and given back (`returnDrafts`): no page, so any load takes it. */
const RETURNED = "returned";

/**
 * Puts drafts taken by `takeDrafts` back, as an earlier load kept them, for the next editor on
 * `slug` or the next load to take.
 */
export function returnDrafts(slug: string, drafts: readonly Draft[]) {
  if (drafts.length === 0) return;
  try {
    put(slug, randomUuid(), { page: RETURNED, drafts: drafts.map(toStored) });
  } catch {
    // Unavailable or full: they live on nowhere, as when keeping them fails.
  }
}

/** The drafts earlier loads of this tab kept for `slug`, removed from storage; this load's stay. */
export function takeDrafts(slug: string): Draft[] {
  try {
    const stored = read(slug);
    const taken: Draft[] = [];
    const left: Record<string, Kept> = {};
    for (const [id, kept] of Object.entries(stored.kept)) {
      if (kept.page === thisPage()) left[id] = kept;
      else if (Array.isArray(kept.drafts)) taken.push(...kept.drafts.flatMap(readDraft));
    }
    write(slug, { v: FORMAT, kept: left });
    return taken;
  } catch {
    return [];
  }
}

function readDraft(draft: Partial<StoredDraft>): Draft[] {
  if (draft.lock === null) {
    const item = "item" in draft ? readItem(draft.item) : null;
    return item ? [{ lock: null, item }] : [];
  }
  const sealed = "sealed" in draft ? draft.sealed : undefined;
  const lock = readLock(draft.lock);
  return lock && typeof sealed === "string" ? [{ lock, sealed }] : [];
}

// A slot as a clip's response holds it: one whose count no clip is derived with would only make the
// passphrase look wrong, or run long.
const StoredSlots = v.array(KeySlot);

function readLock(lock: unknown): ClipKeyLock | null {
  if (!isRecord(lock) || typeof lock.keyId !== "string") return null;
  const slots = v.safeParse(StoredSlots, lock.slots);
  return slots.success ? { keyId: lock.keyId, slots: slots.output } : null;
}

function readItem(item: unknown): DraftItem | null {
  if (!isRecord(item)) return null;
  if ("words" in item) return typeof item.words === "string" ? { words: item.words } : null;
  const doc = "doc" in item ? readDoc(item.doc as Partial<StoredDoc> | null) : null;
  return doc && { doc };
}

function readDoc(doc: Partial<StoredDoc> | null | undefined): DraftDoc | null {
  if (!doc || typeof doc.text !== "string" || typeof doc.state !== "string") return null;
  // Without the clip it was typed on, it is offered to copy, never merged.
  const createdAt = typeof doc.createdAt === "string" ? doc.createdAt : null;
  // Without the text it was typed over, it merges only by its CRDT.
  const base = typeof doc.base === "string" ? doc.base : null;
  try {
    return { text: doc.text, state: fromBase64(doc.state), createdAt, base };
  } catch {
    return null;
  }
}
