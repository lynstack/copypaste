import { KDF_ITERATIONS, MAX_SNAPSHOT_BYTES } from "@copypaste/core/limits";
import { REFUSALS, type RefusalCode } from "@copypaste/core/refusals";
import * as v from "valibot";

// What the API's bodies and headers are built from: field schemas, formats, header names and
// the held clip's entity tag, shared by the server and the browser so both check one contract.
// Each message names the first problem found, in words the person reading it can act on.

/** A clip key's id, base64 (`newKeyId`). */
export const KEY_ID_RE = /^[A-Za-z0-9+/=]{16,64}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
/** A key's write proof as `writeProof` makes it: 32 bytes, base64url without padding. */
const KEY_PROOF_RE = /^[A-Za-z0-9_-]{43}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The header naming the clip a request is about, percent-encoded (`encodeURIComponent`): never its
 * path, which access logs keep (`API_PATHS.clip`).
 */
export const CLIP_NAME_HEADER = "x-clip-name";

/** The header that carries this browser's owner token for a clip. */
export const OWNER_TOKEN_HEADER = "x-owner-token";

/**
 * The header that carries the write proofs of an encrypted clip's keys (`writeProof` in
 * `@copypaste/crypto/clip-keys`), bearer secrets of which the server keeps only a hash: the key a
 * device holds, and one a change of its gives the clip, with no response yet, as a list (`a, b`).
 */
export const CLIP_KEY_PROOF_HEADER = "x-clip-key-proof";

/**
 * The most key proofs one request carries (`CLIP_KEY_PROOF_HEADER`): the key a device holds, and
 * the one a change of its gives the clip while it waits on its response.
 */
export const MAX_KEY_PROOFS = 2;

/**
 * The header naming, by its `createdAt`, the clip a change was asked for on: refused with code
 * "replaced" once the name holds another clip. A save names it in `baseCreatedAt` instead.
 */
export const CLIP_CREATED_AT_HEADER = "x-clip-created-at";

/**
 * The standard header (IETF draft "The Idempotency-Key HTTP Header Field") naming a write by a
 * UUID the device makes for it, the same each time it sends it: the server carries it out once
 * and responds to a retry as it did to the first copy. Every write that could commit twice names
 * one: not a text save, a link turned off, entries dropped, nor a file confirmed or removed. The
 * server refuses each of those writes without it (400), except a save, where it is optional.
 */
export const IDEMPOTENCY_KEY_HEADER = "idempotency-key";

// Each check `refusingUnless` makes, by the refusal its issue stands for.
const REFUSING_CHECKS = new WeakMap<object, RefusalCode>();

/**
 * A check whose issue a person can meet, refused as `code` with its words (`REFUSALS`) rather than
 * a plain 400: `refusalOfIssue` tells it by the check itself, never by its message.
 */
export function refusingUnless<T>(code: RefusalCode, requirement: (input: T) => boolean) {
  const check = (input: T) => requirement(input);
  REFUSING_CHECKS.set(check, code);
  return v.check(check, REFUSALS[code].error);
}

/** The refusal `issue` stands for, when a `refusingUnless` check raised it; undefined otherwise. */
export function refusalOfIssue(issue: v.BaseIssue<unknown>): RefusalCode | undefined {
  const { requirement } = issue;
  return typeof requirement === "function" ? REFUSING_CHECKS.get(requirement) : undefined;
}

export const KDF_ITERATIONS_INVALID = `kdfIterations must be ${KDF_ITERATIONS}`;

export const boolean = (key: string) => v.optional(v.boolean(`${key} must be a boolean`));

export const positiveInteger = (message: string) =>
  v.pipe(v.number(message), v.integer(message), v.minValue(1, message));

/** How many times a clip's setting changed, which a change of it is sent over. */
export const settingVersion = (key: string) => {
  const message = `${key} must be a whole number, 0 or more`;
  return v.pipe(v.number(message), v.integer(message), v.minValue(0, message));
};

/** A clip's `createdAt`, as a change names the clip it was asked for on. */
export const clipCreatedAt = (key: string) =>
  v.pipe(v.string(`${key} must be a timestamp`), v.isoTimestamp(`${key} must be a timestamp`));

/** The value of `CLIP_CREATED_AT_HEADER`. */
export const ClipCreatedAtHeader = clipCreatedAt(CLIP_CREATED_AT_HEADER);

/**
 * A clip by its identity: the name, and the `createdAt` of the clip it held when shown, which a
 * clip made again under the name doesn't share. A change to a clip that exists names it so
 * (`CLIP_CREATED_AT_HEADER`), and is refused as "replaced" on another.
 */
export type ClipRef = { slug: string; createdAt: string };

/**
 * What a device holds of a clip, all of it current at `version`: the clip by its `createdAt`, and
 * whether it was returned to the creator. A GET naming it in If-None-Match (`clipEtag`) gets a
 * 304 while the clip is still so.
 */
export type HeldClip = { createdAt: string; version: number; isOwner: boolean };

/** The standard header a GET names the clip it holds in, as `clipEtag` writes it. */
export const HELD_CLIP_HEADER = "if-none-match";

/** `held` as an entity tag, the form If-None-Match and ETag carry it in. */
export function clipEtag({ createdAt, version, isOwner }: HeldClip): string {
  return `"${version}.${isOwner ? "owner" : "reader"}.${createdAt}"`;
}

const CLIP_ETAG_RE = /^"(\d+)\.(owner|reader)\.([^"]+)"$/;

/** A `createdAt` as the server writes it: UTC, to the microsecond at most. */
const SERVER_TIMESTAMP_RE =
  /^(?!0000)\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?(Z|\+00:00)$/;

/** The largest version a clip can reach: the database counts it in an `int`. */
const MAX_VERSION = 2 ** 31 - 1;

/**
 * The clip an If-None-Match names, as `clipEtag` wrote it from the server's own response; null for
 * anything else, so nothing the database can't hold reaches it (a version past an `int`, a day
 * the month doesn't have, a time not in the server's form).
 */
export function parseClipEtag(header: string | null): HeldClip | null {
  const match = header === null ? null : CLIP_ETAG_RE.exec(header);
  if (!match) return null;
  const [, digits = "", role, createdAt = ""] = match;
  const version = Number(digits);
  if (version > MAX_VERSION || !SERVER_TIMESTAMP_RE.test(createdAt)) return null;
  // Date.parse rolls an impossible day over into the next month; the database refuses it.
  const day = createdAt.slice(0, 10);
  if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) return null;
  return { createdAt, version, isOwner: role === "owner" };
}

export const keyId = (message: string) => v.pipe(v.string(message), v.regex(KEY_ID_RE, message));

export const uuid = (message: string) => v.pipe(v.string(message), v.regex(UUID_RE, message));

/** The value of `IDEMPOTENCY_KEY_HEADER`. */
export const IdempotencyKeyHeader = uuid(`${IDEMPOTENCY_KEY_HEADER} must be a UUID`);

export const base64 = (key: string, maxBytes: number) =>
  v.pipe(
    v.string(`${key} must be base64`),
    v.maxBytes(maxBytes, `${key} is too large`),
    v.regex(BASE64_RE, `${key} must be base64`),
  );

/** Base64 of exactly `length` characters: a stored form whose size the crypto format fixes. */
export const fixedBase64 = (key: string, length: number) => {
  const message = `${key} must be ${length} characters of base64`;
  return v.pipe(v.string(message), v.length(length, message), v.regex(BASE64_RE, message));
};

/** A key's write proof (`KEY_PROOF_RE`), in a body or in `CLIP_KEY_PROOF_HEADER`. */
export const keyProof = (key: string) =>
  v.pipe(
    v.string(`${key} must be a key proof`),
    v.regex(KEY_PROOF_RE, `${key} must be a key proof`),
  );

/** `proofs` as `CLIP_KEY_PROOF_HEADER` carries them: a list, read back by `KeyProofHeader`. */
export const keyProofHeader = (proofs: readonly string[]) => proofs.join(", ");

const KEY_PROOFS_MESSAGE = `${CLIP_KEY_PROOF_HEADER} must be up to ${MAX_KEY_PROOFS} key proofs`;

/**
 * The value of `CLIP_KEY_PROOF_HEADER` (`keyProofHeader`): one key proof or a list of them, up to
 * `MAX_KEY_PROOFS`, read as the list.
 */
export const KeyProofHeader = v.pipe(
  v.string(KEY_PROOFS_MESSAGE),
  v.transform((value) => value.split(",").map((proof) => proof.trim())),
  v.array(keyProof(CLIP_KEY_PROOF_HEADER)),
  v.maxLength(MAX_KEY_PROOFS, KEY_PROOFS_MESSAGE),
);

/** A saved doc's snapshot as a save or a peer sends it; see `SaveClipFields.snapshot`. */
export const SavedSnapshot = base64("snapshot", MAX_SNAPSHOT_BYTES);
