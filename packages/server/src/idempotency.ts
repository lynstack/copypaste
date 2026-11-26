import { findAppliedRequest, type AppliedRequest } from "@copypaste/db/queries";
import { IDEMPOTENCY_KEY_HEADER, IdempotencyKeyHeader } from "@copypaste/protocol/api";
import { HttpError } from "./http.ts";
import { parseHeader } from "./request-parsing.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * Carries out the write `req` names by its `Idempotency-Key` once (`carryOut`, given the key to
 * keep with the change; null when the request names none): a copy sent again after the first was
 * carried out is answered by `replay` from its record. `replay` answers null when the record
 * doesn't fit the request as it is now (the clip it changed was replaced): then the copy is
 * handled as new, and refused like any write on a clip it didn't name. A refusal is checked
 * against the record again, as the first copy may have landed while this one was checked.
 */
export async function once(
  deps: ServerDeps,
  req: Request,
  carryOut: (key: string | null) => Promise<Response>,
  replay: (applied: AppliedRequest) => Promise<Response | null>,
): Promise<Response> {
  const key = parseHeader(req, IDEMPOTENCY_KEY_HEADER, IdempotencyKeyHeader);
  if (key === null) return carryOut(null);
  const answered = await replayed(deps, key, replay);
  if (answered) return answered;
  try {
    return await carryOut(key);
  } catch (err) {
    if (!(err instanceof HttpError) || err.status >= 500) throw err;
    const raced = await replayed(deps, key, replay);
    if (raced) return raced;
    throw err;
  }
}

async function replayed(
  deps: ServerDeps,
  key: string,
  replay: (applied: AppliedRequest) => Promise<Response | null>,
): Promise<Response | null> {
  const applied = await findAppliedRequest(deps.db(), key);
  return applied && replay(applied);
}
