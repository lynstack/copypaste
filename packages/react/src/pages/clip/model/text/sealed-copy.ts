import { type ClipKeyLock, openBytes, sealBytes } from "#/entities/clip";
import { itemFromJson, itemToJson, type DraftItem, type SealedDraft } from "./unsaved-draft";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** `item` sealed under `key`, whose lock is `lock`, as `unsaved-draft` keeps a sealed draft. */
export async function sealItem(
  key: CryptoKey,
  lock: ClipKeyLock,
  item: DraftItem,
): Promise<SealedDraft> {
  const under = { key, keyId: lock.keyId };
  return { lock, sealed: await sealBytes(under, "draft", encoder.encode(itemToJson(item))) };
}

/** What `sealItem` sealed under `key`; null if it doesn't open under it. */
export async function openItem(key: CryptoKey, draft: SealedDraft): Promise<DraftItem | null> {
  const under = { key, keyId: draft.lock.keyId };
  const bytes = await openBytes(under, "draft", draft.sealed).catch(() => null);
  return bytes && itemFromJson(decoder.decode(bytes));
}

/**
 * Text sealed under a key, for a tab that may lose the key before it is saved or dismissed:
 * `draft` is null until sealing ends (`filled`), and stays null if it fails, leaving the text in
 * memory alone.
 */
export type SealedCopy = { draft: SealedDraft | null; filled: Promise<void> };

/** Starts sealing `words` under `key`, whose lock is `lock`; the copy fills once it ends. */
export function sealCopy(key: CryptoKey, lock: ClipKeyLock, words: string): SealedCopy {
  const copy: SealedCopy = { draft: null, filled: Promise.resolve() };
  copy.filled = sealItem(key, lock, { words }).then(
    (draft) => void (copy.draft = draft),
    () => {},
  );
  return copy;
}

/** A copy already sealed: the draft the text was opened from. */
export const sealedAs = (draft: SealedDraft): SealedCopy => ({ draft, filled: Promise.resolve() });
