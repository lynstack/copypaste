// The requests kept by their Idempotency-Key, as the SQL tests send and read them.
import { maybeOne } from "./test-db.ts";
import type { AppliedRow } from "../src/clip-requests.ts";

/** An `Idempotency-Key` the tests send. */
export const REQUEST_KEY = "66666666-6666-4666-8666-666666666666";

type KeptRequest = AppliedRow & { hours: number };

/** The request kept under `key`, with how many hours from now it is kept for. */
export const keptRequest = (key = REQUEST_KEY) =>
  maybeOne<KeptRequest>(
    `select clip_id, kind, version, answer,
       round(extract(epoch from expires_at - now()) / 3600)::int as hours
     from clip_requests where idempotency_key = $1`,
    [key],
  );
