import type { ClipFileRow, ClipWithFiles } from "@copypaste/db/rows";
import { CLIP_NAME_HEADER, OWNER_TOKEN_HEADER } from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { expect } from "vitest";
import type { RouteParams } from "../http.ts";

/** When `clipRow`'s clip was made, unless a test names another. */
const CLIP_ROW_CREATED_AT = "2026-01-01T00:00:00.000Z";

/** What a save to `clipRow`'s clip names it by, as every save to a clip that exists must. */
export const TO_CLIP_ROW = { mustExist: true, baseCreatedAt: CLIP_ROW_CREATED_AT } as const;

/** The columns of a clip row encrypted under a passphrase's key, its salt `SAVE_CASE`'s. */
export const UNDER_PASSPHRASE = {
  encrypted: true,
  salt: SAVE_CASE.salt,
  key_check: SAVE_CASE.keyCheck,
  key_kind: "passphrase",
  kdf_iterations: SAVE_CASE.kdfIterations,
} as const;

/** The columns of a clip row encrypted under a link's key, its salt `SAVE_CASE`'s. */
export const UNDER_LINK = { ...UNDER_PASSPHRASE, key_kind: "link", kdf_iterations: null } as const;

/** A clip row as the DB returns it, with sensible defaults. */
export function clipRow(overrides: Partial<ClipWithFiles> = {}): ClipWithFiles {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "my-clip",
    content: "hello",
    crdt_state: null,
    crdt_snapshot: null,
    last_save_id: null,
    encrypted: false,
    salt: null,
    key_check: null,
    key_kind: null,
    kdf_iterations: null,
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
    clip_files: [],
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
    size: 5,
    uploaded: true,
    created_at: "2026-01-01T00:00:00.000Z",
    confirm_by: "2026-01-01T00:30:00.000Z",
    expires_at: uploaded ? "2099-01-01T00:00:00.000Z" : null,
    ...overrides,
  };
}

/** A pending upload of the fixture clip that may still be confirmed whenever a test runs. */
export function pendingFileRow(overrides: Partial<ClipFileRow> = {}): ClipFileRow {
  return fileRow({ uploaded: false, confirm_by: "9999-12-31T23:59:59.000Z", ...overrides });
}

/** The fixture file (`fileRow()`) as the API answers it, with no download link. */
export const SHOWN_FILE = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "notes.txt",
  mime: "text/plain",
  size: 5,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2099-01-01T00:00:00.000Z",
} as const;

/** The template a route called by a test, not through the router, is logged under. */
export const TEST_ROUTE = "/api/test";

/**
 * Calls a route, not through the router, with a JSON body: about the clip `slug`, named in its
 * header as the page names it (`CLIP_NAME_HEADER`), with the rest as the route's path params.
 */
export function callRoute<P extends Record<string, string>>(
  handler: (req: Request, ctx: RouteParams<P>) => Promise<Response>,
  { slug, ...pathParams }: P & { slug?: string },
  init: { method?: string; body?: unknown; ownerToken?: string; headers?: HeadersInit } = {},
) {
  const headers = new Headers(init.headers);
  if (slug !== undefined) headers.set(CLIP_NAME_HEADER, encodeURIComponent(slug));
  if (init.ownerToken) headers.set(OWNER_TOKEN_HEADER, init.ownerToken);
  const params = pathParams as P;
  const req = new Request("http://test/api", {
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
