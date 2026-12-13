import type { NewKeySlot } from "@copypaste/db/queries";
import type { ClipFileRow, ClipKeySlotRow, WholeClip } from "@copypaste/db/rows";
import {
  CLIP_KEY_PROOF_HEADER,
  CLIP_NAME_HEADER,
  IDEMPOTENCY_KEY_HEADER,
  OWNER_TOKEN_HEADER,
} from "@copypaste/protocol/api";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { expect } from "vitest";
import { hashSecret } from "../hashed-secret.ts";
import type { RouteParams } from "../http.ts";

/** When `clipRow`'s clip was made, unless a test names another. */
const CLIP_ROW_CREATED_AT = "2026-01-01T00:00:00.000Z";

/** What a save to `clipRow`'s clip names it by, as every save to a clip that exists must. */
export const TO_CLIP_ROW = { mustExist: true, baseCreatedAt: CLIP_ROW_CREATED_AT } as const;

/** `SAVE_CASE`'s slots as the database reads them (`clip_key_slots_of`), under its key id. */
export const SLOT_ROWS: ClipKeySlotRow[] = [
  {
    key_id: SAVE_CASE.keyId,
    slot_id: PASSPHRASE_SLOT.slotId,
    kind: "passphrase",
    salt: PASSPHRASE_SLOT.salt,
    kdf_iterations: PASSPHRASE_SLOT.kdfIterations,
    wrapped_root: PASSPHRASE_SLOT.wrappedRoot,
    sealed_secret: null,
    created_at: "2026-01-01T00:00:00.000Z",
    seq: 1,
  },
  {
    key_id: SAVE_CASE.keyId,
    slot_id: LINK_SLOT.slotId,
    kind: "link",
    salt: LINK_SLOT.salt,
    kdf_iterations: null,
    wrapped_root: LINK_SLOT.wrappedRoot,
    sealed_secret: LINK_SLOT.sealedSecret,
    created_at: "2026-01-01T00:00:00.000Z",
    seq: 2,
  },
];

/**
 * The columns of an encrypted clip row: `SAVE_CASE`'s key id, the hash of its key's proof
 * (`SAVE_CASE.keyProof`) and its slots.
 */
export const IN_SLOTS = {
  encrypted: true,
  key_id: SAVE_CASE.keyId,
  write_proof_hash: hashSecret(SAVE_CASE.keyProof),
  clip_key_slots: SLOT_ROWS,
} as const;

/** The headers of a request proving `IN_SLOTS`' key when `proves`, by its write proof. */
export const proofHeaders = (proves = false): Record<string, string> =>
  proves ? { [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof } : {};

/** A clip row as the DB returns it, with sensible defaults. */
export function clipRow(overrides: Partial<WholeClip> = {}): WholeClip {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "my-clip",
    content: "hello",
    crdt_state: null,
    crdt_snapshot: null,
    last_save_id: null,
    encrypted: false,
    key_id: null,
    write_proof_hash: null,
    burn_after_read: false,
    owner_token_hash: "hash",
    version: 1,
    snapshot_version: 0,
    burn_version: 0,
    expiry_version: 0,
    created_at: CLIP_ROW_CREATED_AT,
    updated_at: "2026-01-01T00:00:00.000Z",
    expires_at: "2099-01-01T00:00:00.000Z",
    kept_while_used: false,
    kept_days: null,
    entry_public_key: null,
    pending_entries: 0,
    clip_files: [],
    clip_key_slots: [],
    clip_links: [],
    clip_updates: [],
    ...overrides,
  };
}

export function fileRow(overrides: Partial<ClipFileRow> = {}): ClipFileRow {
  const uploaded = overrides.uploaded ?? true;
  return {
    id: "22222222-2222-4222-8222-222222222222",
    clip_id: "11111111-1111-4111-8111-111111111111",
    storage_path: "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222",
    name: "notes.txt",
    mime: "text/plain",
    seq: 1,
    size: 5,
    uploaded: true,
    created_at: "2026-01-01T00:00:00.000Z",
    confirm_by: "2026-01-01T00:30:00.000Z",
    expires_at: uploaded ? "2099-01-01T00:00:00.000Z" : null,
    key_id: null,
    wrapped_key: null,
    ...overrides,
  };
}

/** A pending upload of the fixture clip that may still be confirmed whenever a test runs. */
export function pendingFileRow(overrides: Partial<ClipFileRow> = {}): ClipFileRow {
  return fileRow({ uploaded: false, confirm_by: "9999-12-31T23:59:59.000Z", ...overrides });
}

/** The fixture file (`fileRow()`) as the API returns it, with no download link. */
export const SHOWN_FILE = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "notes.txt",
  mime: "text/plain",
  size: 5,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2099-01-01T00:00:00.000Z",
  wrappedKey: null,
} as const;

/** The `Idempotency-Key` `keyed` sends by default, which no record a test sets up is kept under. */
export const SENT_KEY = "abababab-abab-4bab-8bab-abababababab";

let keysMinted = 0;

/** An `Idempotency-Key` no other request of the run sends, for a write that is not a retry. */
export function freshKey(): string {
  keysMinted += 1;
  return `00000000-0000-4000-8000-${String(keysMinted).padStart(12, "0")}`;
}

/** `headers` with an `Idempotency-Key`, `key`, without which a keyed write is refused. */
export const keyed = (
  headers: Record<string, string> = {},
  key: string = SENT_KEY,
): Record<string, string> => ({ ...headers, [IDEMPOTENCY_KEY_HEADER]: key });

/** The template a route called by a test, not through the router, is logged under. */
export const TEST_ROUTE = "/api/test";

/**
 * Calls a route, not through the router, with a JSON body: about the clip `slug`, named in its
 * header as the page names it (`CLIP_NAME_HEADER`), with the rest as the route's path params.
 */
export function callRoute<P extends Record<string, string>>(
  handler: (req: Request, ctx: RouteParams<P>) => Promise<Response>,
  { slug, ...pathParams }: P & { slug?: string },
  init: {
    method?: string;
    body?: unknown;
    ownerToken?: string;
    headers?: HeadersInit;
    /** The request's query string, without its "?". */
    query?: string;
  } = {},
) {
  const headers = new Headers(init.headers);
  if (slug !== undefined) headers.set(CLIP_NAME_HEADER, encodeURIComponent(slug));
  if (init.ownerToken) headers.set(OWNER_TOKEN_HEADER, init.ownerToken);
  const params = pathParams as P;
  const req = new Request(`http://test/api${init.query ? `?${init.query}` : ""}`, {
    method: init.method ?? "POST",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  return handler(req, { params: Promise.resolve(params), route: TEST_ROUTE });
}

/** Asserts a refusal: its status, and the code the page words it by. */
export async function expectRefusal(
  res: Response | Promise<Response>,
  status: number,
  code: string,
) {
  const answer = await res;
  expect(answer.status).toBe(status);
  expect(await answer.json()).toMatchObject({ code });
}

/**
 * `slots` as `clip_key_slots` stores them under `keyId` at `createdAt`, numbered after the clip's
 * `after` in the order given, as the table's identity numbers them (`insert_key_slots`).
 */
export function slotRows(
  slots: readonly NewKeySlot[],
  keyId: string,
  createdAt: string,
  after: readonly ClipKeySlotRow[] = [],
): ClipKeySlotRow[] {
  const last = Math.max(0, ...after.map((s) => s.seq));
  return slots.map((slot, i) => ({
    ...slot,
    key_id: keyId,
    created_at: createdAt,
    seq: last + i + 1,
  }));
}
