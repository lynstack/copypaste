"use client";

import type { OwnerTokens } from "@copypaste/client/api";
import { clipStorageKey, isOwnerToken, randomOwnerToken } from "#/shared/lib";

// The owner token is the only proof of ownership: it leaves this browser only as a request header.
const ownerKey = (slug: string) => clipStorageKey("owner", slug);

/**
 * The token this browser holds for `slug`, claimed or granted: it proves nothing until the server
 * answers `isOwner`. Null when there is none or storage is unavailable.
 */
function getOwnerToken(slug: string): string | null {
  try {
    return localStorage.getItem(ownerKey(slug));
  } catch {
    return null;
  }
}

/** Does nothing when storage is unavailable. */
function setOwnerToken(slug: string, token: string) {
  try {
    localStorage.setItem(ownerKey(slug), token);
  } catch {
    // Storage unavailable (private mode); the creator just loses owner privileges on reload.
  }
}

export function clearOwnerToken(slug: string) {
  try {
    localStorage.removeItem(ownerKey(slug));
  } catch {}
}

/**
 * The token a create of `slug` claims ownership with: the one stored, else a new one, stored
 * before the create goes out so that a retry sends the same. Null when storage is unavailable.
 */
function claimOwnerToken(slug: string): string | null {
  const stored = getOwnerToken(slug);
  if (stored !== null && isOwnerToken(stored)) return stored;
  setOwnerToken(slug, randomOwnerToken());
  return getOwnerToken(slug);
}

/** Forgets `token` for `slug`, unless another tab has stored a different one since. */
function dropOwnerToken(slug: string, token: string) {
  if (getOwnerToken(slug) === token) clearOwnerToken(slug);
}

/** This browser's owner tokens, as the clip API's client takes them. */
export const browserOwnerTokens: OwnerTokens = {
  get: getOwnerToken,
  claim: claimOwnerToken,
  set: setOwnerToken,
  drop: dropOwnerToken,
};
