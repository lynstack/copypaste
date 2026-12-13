import { ReadRefused } from "@copypaste/db/driver";
import {
  findAndCountAppliedRequest,
  type AppliedRequest,
  type AppliedRequestKind,
} from "@copypaste/db/queries";
import { IDEMPOTENCY_KEY_HEADER, IdempotencyKeyHeader } from "@copypaste/protocol/api";
import { readBudgetOf } from "./address-budget.ts";
import { HttpError } from "./http.ts";
import { parseHeader } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Carries out the write `req` names by its `Idempotency-Key` once (`carryOut`, given the key to
 * keep with the change), refusing a request that names none with 400, as a copy of it sent again
 * could not be told apart from a new write. A retry after the first copy was carried out gets
 * `replay`'s response, from its record, which is of one of `kinds`: the writes this route records.
 * A key that names a record of another kind names no copy of this request. `replay` returns null
 * when the record doesn't fit the request as it is now (the clip it changed was replaced): then
 * the copy is handled as new, and refused like any write on a clip it didn't name. A refusal is
 * checked against the record again, as the first copy may have committed while this one was
 * checked.
 */
export async function once(
  deps: ServerDeps,
  req: Request,
  kinds: readonly AppliedRequestKind[],
  carryOut: (idempotencyKey: string) => Promise<Response>,
  replay: (applied: AppliedRequest) => Promise<Response | null>,
): Promise<Response> {
  const key = parseHeader(req, IDEMPOTENCY_KEY_HEADER, IdempotencyKeyHeader);
  if (key === null) throw new HttpError(400, `Send an ${IDEMPOTENCY_KEY_HEADER} header`);
  return carryOutOnce(deps, req, key, kinds, carryOut, replay);
}

/**
 * `once`, for a save alone, whose `Idempotency-Key` is optional: a text save sends none, as its
 * `saveId` (or `createOnly`, for a create) keeps a copy sent again from committing twice. A save
 * naming no key is carried out with null, looking up no record.
 */
export async function onceWhenKeyed(
  deps: ServerDeps,
  req: Request,
  kinds: readonly AppliedRequestKind[],
  carryOut: (idempotencyKey: string | null) => Promise<Response>,
  replay: (applied: AppliedRequest) => Promise<Response | null>,
): Promise<Response> {
  const key = parseHeader(req, IDEMPOTENCY_KEY_HEADER, IdempotencyKeyHeader);
  if (key === null) return carryOut(null);
  return carryOutOnce(deps, req, key, kinds, carryOut, replay);
}

async function carryOutOnce(
  deps: ServerDeps,
  req: Request,
  key: string,
  kinds: readonly AppliedRequestKind[],
  carryOut: (idempotencyKey: string) => Promise<Response>,
  replay: (applied: AppliedRequest) => Promise<Response | null>,
): Promise<Response> {
  const answered = await replayed(deps, req, key, kinds, replay);
  if (answered) return answered;
  try {
    return await carryOut(key);
  } catch (err) {
    const isRefusal = err instanceof ReadRefused || (err instanceof HttpError && err.status < 500);
    if (!isRefusal) throw err;
    const raced = await replayed(deps, req, key, kinds, replay);
    if (raced) return raced;
    throw err;
  }
}

async function replayed(
  deps: ServerDeps,
  req: Request,
  key: string,
  kinds: readonly AppliedRequestKind[],
  replay: (applied: AppliedRequest) => Promise<Response | null>,
): Promise<Response | null> {
  const applied = await findAndCountAppliedRequest(deps.db(), key, readBudgetOf(deps, req));
  return applied && kinds.includes(applied.kind) ? replay(applied) : null;
}
