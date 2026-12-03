import type { RefusalCode } from "@copypaste/core/refusals";
import type { SitePass } from "./site-pass.ts";
import type { Upload } from "./upload.ts";

/**
 * The owner tokens this device holds, one per clip: the only proof of ownership, which leaves the
 * device only as a request header. Each method may find storage unavailable: `get` and `claim`
 * then return null, and `set` and `drop` do nothing.
 */
export type OwnerTokens = {
  /** The token held for `slug`; it proves nothing until a response says `isOwner`. */
  get(slug: string): string | null;
  /**
   * The token a create of `slug` claims ownership with: the one held when well formed, else a new
   * one, stored before the create goes out so that a retry sends the same.
   */
  claim(slug: string): string | null;
  set(slug: string, token: string): void;
  /** Forgets `token` for `slug`, unless another one was stored since. */
  drop(slug: string, token: string): void;
};

/**
 * The write proofs of the keys each clip is open under on this device (`ClipKey.proof`): the key
 * it holds, and one a change of its gives the clip while it waits on its response, up to
 * `MAX_KEY_PROOFS`; none for a clip it holds no key of. Held in memory: they leave the device only
 * as a request header (`keyProofHeader`).
 */
export type KeyProofs = { get(slug: string): readonly string[] };

/** What a clip API client is made on: where the API is, and the device's own parts. */
export type ClipApiDeps = {
  /** The absolute or page-relative URL of the API's `path` (`/api/…`), base path included. */
  url: (path: string) => string;
  ownerTokens: OwnerTokens;
  /** The write proofs of the keys it holds; none by default, as for a device holding no key. */
  keyProofs?: KeyProofs;
  /** Puts a file's bytes to storage; `fetchUpload` by default, which reports no progress. */
  upload?: Upload;
  /** Told each response's `Date` header with the round trip it came in, in epoch ms. */
  onAnswer?: (date: string | null, sentAt: number, receivedAt: number) => void;
  /**
   * Told the code of each refusal a call ends with, before it throws it: not a `siteLocked` the
   * site's lock sends the call again past (`sitePass`).
   */
  onRefused?: (code: RefusalCode) => void;
  /** Told each response this client can't read (`ApiError.outOfStep`), before it throws. */
  onOutOfStep?: () => void;
  /** A locked site's pass, for a client that isn't a browser; a page's browser sends a cookie. */
  sitePass?: SitePass;
};
