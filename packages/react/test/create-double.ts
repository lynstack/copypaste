import { type ClipPayload, type ClipSaveResponse, SaveClipRequest } from "@copypaste/protocol/api";
import * as v from "valibot";
import type * as SharedApi from "#/shared/api";

/** When every clip the double creates was made. */
export const CREATED_AT = "2026-01-01T00:00:00.000Z";

/** A create the double was sent: its name, its body and its `Idempotency-Key`. */
export type SentCreate = { slug: string; body: SaveClipRequest; idempotencyKey: string };

/** Each create sent, in order; cleared by `resetCreates`. */
export const sentCreates: SentCreate[] = [];

/**
 * What the next creates do before they are answered, in order: wait (a hold) or throw (a refusal,
 * a lost answer). A create with none queued is answered at once.
 */
export const beforeAnswers: (() => Promise<void> | void)[] = [];

export function resetCreates() {
  sentCreates.length = 0;
  beforeAnswers.length = 0;
}

/** The clip a create of `body` under `slug` makes, as the route answers it. */
export function createdClip(slug: string, body: SaveClipRequest): ClipPayload {
  return {
    slug,
    encrypted: body.encrypted ?? false,
    salt: body.salt ?? null,
    // As the route stores them: the request's schema drops them from a plain clip's body.
    keyKind: body.keyKind ?? null,
    kdfIterations: body.kdfIterations ?? null,
    burnAfterRead: body.burnAfterRead ?? false,
    version: 1,
    burnVersion: 0,
    expiryVersion: 0,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    expiresAt: null,
    keptDays: null,
    isOwner: true,
    files: [],
    content: body.content ?? "",
    state: null,
    updates: [],
  };
}

/**
 * `#/shared/api` with an `api.save` that creates: a `createOnly` save is answered `created` with
 * `createdClip`, the route's answer when the name is free. Each test file of a create mocks it
 * with this, and reads `sentCreates`.
 */
export async function createDouble(
  importOriginal: () => Promise<typeof SharedApi>,
): Promise<typeof SharedApi> {
  const actual = await importOriginal();
  async function save(
    slug: string,
    body: SaveClipRequest,
    { idempotencyKey }: { idempotencyKey: string },
  ): Promise<ClipSaveResponse> {
    v.parse(SaveClipRequest, body);
    sentCreates.push({ slug, body, idempotencyKey });
    await beforeAnswers.shift()?.();
    if (!body.createOnly) throw new Error("The create double answers creates alone");
    return { created: true, clip: createdClip(slug, body), ownerToken: "owner" };
  }
  return { ...actual, api: { ...actual.api, save } };
}
