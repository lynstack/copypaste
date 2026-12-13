import { appStorageKey } from "./app-storage-key";

/**
 * What this browser stores per clip: the owner token, a tab's unsaved text, the text view, the
 * key of an encrypted clip it was asked to remember, and the files sent straight to or from
 * another device on it.
 */
export type ClipStorageKind = "owner" | "unsaved" | "view" | "key" | "transfers";

/** 53-bit cyrb53 hash of `text`, in base 36. */
function nameHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The start of every key `clipStorageKey` gives data of `kind`, whatever the clip. */
export const clipStorageKeyPrefix = (kind: ClipStorageKind): string => appStorageKey(`${kind}:`);

/**
 * Where data of `kind` for the clip `slug` is stored. The clip name is the secret, so the key
 * holds a hash of it; a hash with no secret still lets someone who reads storage confirm a name
 * they guess.
 */
export function clipStorageKey(kind: ClipStorageKind, slug: string): string {
  return `${clipStorageKeyPrefix(kind)}${nameHash(slug)}`;
}
