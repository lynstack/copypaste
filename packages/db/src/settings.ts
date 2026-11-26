import * as v from "valibot";

/** The plain Postgres the `postgres` driver connects to: a secret, its password in it. */
export const PostgresUrl = v.pipe(
  v.string(),
  v.regex(/^postgres(ql)?:\/\/[^\s]+$/, "must be a postgres:// or postgresql:// URL"),
);

/** The most connections one process's pool holds, when its settings name none. */
export const DEFAULT_POOL_MAX = 10;

/** The most connections a pool may be set to hold, inclusive. */
export const POOL_MAX_BOUNDS = { min: 1, max: 1000 } as const;

/** The most connections the pool holds: a whole number within `POOL_MAX_BOUNDS`. */
export const PoolMax = v.pipe(
  v.string(),
  v.regex(/^\d+$/, `must be a whole number from ${POOL_MAX_BOUNDS.min} to ${POOL_MAX_BOUNDS.max}`),
  v.transform(Number),
  v.minValue(
    POOL_MAX_BOUNDS.min,
    `must be a whole number from ${POOL_MAX_BOUNDS.min} to ${POOL_MAX_BOUNDS.max}`,
  ),
  v.maxValue(
    POOL_MAX_BOUNDS.max,
    `must be a whole number from ${POOL_MAX_BOUNDS.min} to ${POOL_MAX_BOUNDS.max}`,
  ),
);

/**
 * What lies between the app and Postgres; the first is the default. `session`: Postgres itself,
 * or a pooler that gives a client one connection for its session. `transaction`: a pooler that
 * hands each transaction any connection (PgBouncer's or Supavisor's transaction mode), which
 * keeps neither a role set at connect nor a prepared statement.
 */
export const POOLERS = ["session", "transaction"] as const;
export type Pooler = (typeof POOLERS)[number];

export const PoolerName = v.picklist(POOLERS, `must be one of ${POOLERS.join(", ")}`);

/**
 * The REST root of a PostgREST API, such as a Supabase project's `/rest/v1`: http(s), read
 * without a slash last, which would put a second one before each function's path.
 */
export const PostgrestUrl = v.pipe(
  v.string(),
  v.trim(),
  v.url("must be an http(s) URL, e.g. https://api.example.com"),
  v.check(
    (url) => /^https?:\/\//.test(url),
    "must be an http(s) URL, e.g. https://api.example.com",
  ),
  v.transform((url) => url.replace(/\/+$/, "")),
);

/**
 * How the `postgrest` driver reaches its API as `service_role`, at `url`, its REST root: with
 * `token`, a JWT whose role is `service_role`, sent as the Bearer token, and `apiKey`, what a
 * gateway in front of it asks for in `apikey` (null for none); or, behind Supabase's gateway,
 * with a secret key as `apiKey` alone (`token` null), which the gateway turns into that JWT.
 */
export type PostgrestConnection =
  | { url: string; token: string; apiKey: string | null }
  | { url: string; token: null; apiKey: string };

/** How the `postgres` driver connects: the database, its pool's size and what lies between. */
export type PostgresConnection = { url: string; poolMax: number; pooler: Pooler };
