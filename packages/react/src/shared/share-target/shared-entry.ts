import { appStorageKey, type IndexedDbStoreName } from "../lib";

/**
 * The form fields the manifest's share target posts, by what each holds: the shared title, text
 * and link, and its files.
 */
export const SHARE_FIELDS = { title: "title", text: "text", url: "url", files: "files" } as const;

/**
 * The query parameter the home page is sent to with when a share didn't arrive, and its values:
 * `failed`, nothing was kept (no worker took it, or it couldn't be stored); `too_large`, it held
 * more than `SHARE_MAX_BYTES`.
 */
export const SHARE_ERROR_PARAM = "share_error";
export const SHARE_ERRORS = { failed: "failed", tooLarge: "too_large" } as const;
export type ShareError = (typeof SHARE_ERRORS)[keyof typeof SHARE_ERRORS];

/** Where shares wait until the home page uses or discards them, in this browser alone. */
export const SHARED_STORE: IndexedDbStoreName = { db: appStorageKey("shared"), store: "shared" };

/**
 * Bytes every waiting share holds at most together (text counted as UTF-8): a share past it is
 * refused, and older ones are dropped to make room for a new one, so another site posting to the
 * share target fills no more of the browser's storage than this.
 */
export const SHARE_MAX_BYTES = 128 * 1024 * 1024;

/** How long a share waits to be used, from when it arrived; past it, it is deleted unseen. */
export const SHARE_TTL_MS = 24 * 60 * 60 * 1000;

/** A share as stored: when it arrived (epoch ms), its bytes as `SHARE_MAX_BYTES` counts them. */
export type StoredShare = {
  sharedAt: number;
  bytes: number;
  title: string;
  text: string;
  url: string;
  files: File[];
};
