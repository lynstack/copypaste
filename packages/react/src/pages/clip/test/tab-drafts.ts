import { afterEach, expect } from "vitest";
import type { ClipKeyLock } from "#/entities/clip";
import { encodeState, replaceText, seedDoc } from "#/shared/crdt";
import { toBase64 } from "#/shared/lib";
import { eventually, openTab, type Tab } from "./clip-editor-tabs";
import { fakeOpen } from "./fake-crypto";
import { clipFixture, world } from "./fake-world";
import { untilSaveAttempted } from "./waits";
import { FORMAT, storageKeyFor, type Stored } from "../model/text/unsaved-draft";

// What the ClipEditor tests read from and put in the tab's storage of unsaved text.

/** Where the tab keeps the clip's unsaved text. */
export const DRAFTS_KEY = storageKeyFor("my-clip");
/** When the default clip was created, as the fake world makes it. */
const CREATED_AT = clipFixture().createdAt;

/** Each test starts with nothing kept in the tab's storage. */
export function setupDraftTests() {
  afterEach(() => {
    sessionStorage.clear();
  });
}

/** A stored draft as the tests read it, whether plaintext or sealed. */
type StoredDraft = {
  lock: ClipKeyLock | null;
  item?: { words: string } | { doc: { text: string } };
  sealed?: string;
};
const drafts = (): StoredDraft[] => {
  const raw = sessionStorage.getItem(DRAFTS_KEY);
  if (raw === null) return [];
  return Object.values((JSON.parse(raw) as Stored).kept).flatMap((kept) => kept.drafts);
};
/** What is kept as plaintext: the text offered to copy, joined, and the doc; null if nothing. */
export const read = () => {
  const items = drafts().flatMap((d) => (d.lock === null && d.item ? [d.item] : []));
  if (items.length === 0) return null;
  const words = items.flatMap((item) => ("words" in item ? [item.words] : [])).join("\n\n");
  const doc = items.flatMap((item) => ("doc" in item ? [item.doc] : []))[0] ?? null;
  return { words, doc };
};
/** The text kept as plaintext in the tab: the text offered to copy, then the kept doc's text. */
export const stored = () => {
  const kept = read();
  return kept && [kept.words, kept.doc?.text].filter(Boolean).join("\n\n");
};
/** The text to copy a fake-sealed draft holds, or its doc's text. */
export const opened = (draft: StoredDraft) => {
  const item = JSON.parse(new TextDecoder().decode(fakeOpen(draft.sealed ?? "", true))) as {
    words?: string;
    doc?: { text: string };
  };
  return item.words ?? item.doc?.text;
};
/** The drafts kept sealed under a key. */
export const sealedDrafts = () => drafts().filter((d) => d.lock !== null);
/** Whether `words` sit anywhere in the tab's storage as they are. */
export const inStorage = (words: string) =>
  Object.keys(sessionStorage).some((k) => sessionStorage.getItem(k)?.includes(words));
/** Stores `draft` as an earlier load of the tab kept it, as a discarded tab leaves it. */
export const keptByEarlierLoad = (draft: object) =>
  sessionStorage.setItem(
    DRAFTS_KEY,
    JSON.stringify({ v: FORMAT, kept: { earlier: { page: "an-earlier-load", drafts: [draft] } } }),
  );
/** What this load kept, as the next load of the tab finds it. */
export function asEarlierLoad() {
  const raw = sessionStorage.getItem(DRAFTS_KEY);
  if (raw === null) throw new Error("Nothing kept");
  const stored = JSON.parse(raw) as Stored;
  for (const kept of Object.values(stored.kept)) kept.page = "an-earlier-load";
  sessionStorage.setItem(DRAFTS_KEY, JSON.stringify(stored));
}
/**
 * The doc an earlier load of the tab kept, as a discarded tab leaves it: grown from the clip's
 * seed ("hello"), then turned into `text` by that load's own client, never saved.
 */
export function keptDocEarlier(
  text: string,
  createdAt: string | null = CREATED_AT,
  /** The text it was typed over; null for a page that kept none. */
  base: string | null = "hello",
) {
  const doc = seedDoc("hello", "hello");
  replaceText(doc, text, "typed");
  const state = toBase64(encodeState(doc));
  keptByEarlierLoad({ lock: null, item: { doc: { text, state, createdAt, base } } });
}
/** Text to copy that an earlier load of the tab kept, as a discarded tab leaves it. */
export const keptEarlier = (words: string) => keptByEarlierLoad({ lock: null, item: { words } });

/**
 * Opens the clip and types text that can't be saved, the server unreachable, until their save
 * has failed.
 */
export async function typeOffline(words: string): Promise<Tab> {
  const a = openTab();
  await eventually(() => expect(a.text()).toBe("hello"));
  world.failSave = 503;
  const attempts = world.saveAttempts;
  a.type(words);
  await untilSaveAttempted(attempts);
  return a;
}
