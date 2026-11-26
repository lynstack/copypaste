import {
  DEFAULT_POOL_MAX,
  POOLERS,
  PoolerName,
  PoolMax,
  PostgresUrl,
  PostgrestUrl,
  type PostgresConnection,
  type PostgrestConnection,
} from "@copypaste/db/settings";
import { noSettings, oneOf, optional, readSettings, required, TEXT } from "./read-settings.ts";
import { UNSET, type Source } from "./source.ts";
import type { SupabaseProject } from "./supabase-settings.ts";

/** The database drivers, by name; the first is the default. */
export const DB_DRIVERS = ["postgrest", "postgres"] as const;
export type DbDriverName = (typeof DB_DRIVERS)[number];

/** What an error names the database's driver setting by when the config file sets it. */
export const DB_DRIVER_KEY = "db.driver";

/** Where the database's settings come from. */
export type DbSources = {
  driver: Source;
  /**
   * The `postgrest` driver's API; its URL unset, the Supabase project's (`supabase`), reached
   * with its secret key as the API key alone.
   */
  postgrest?: { url: Source; token: Source; apiKey?: Source };
  /** The `postgres` driver's database; unset, a pool of `DEFAULT_POOL_MAX`, no pooler between. */
  postgres?: { url: Source; poolMax?: Source; pooler?: Source };
};

/** The database's settings, by its driver. */
export type DbSettings =
  ({ driver: "postgrest" } & PostgrestConnection) | ({ driver: "postgres" } & PostgresConnection);

/** The Supabase project a `postgrest` database falls back to, and its URL as the build wrote it. */
export type SupabaseFallback = { project: () => SupabaseProject; url: Source };

/** The plain Postgres's URL `sources` name, whichever driver the app runs on. */
export function readPostgresUrl(sources: DbSources): string {
  const postgres = sources.postgres ?? noSettings("postgres");
  return readSettings({ url: required(postgres.url, PostgresUrl) }).url;
}

function postgrestConnection(sources: DbSources, supabase: SupabaseFallback): PostgrestConnection {
  const own = sources.postgrest;
  const namesItsOwnApi = own !== undefined && Boolean(own.url.read().value);
  if (namesItsOwnApi) {
    return readSettings({
      url: required(own.url, PostgrestUrl),
      token: required(own.token, TEXT),
      apiKey: optional(own.apiKey ?? UNSET, TEXT),
    });
  }
  const { secretKey } = supabase.project();
  const { url } = readSettings({ url: required(supabase.url, PostgrestUrl) });
  return { url: `${url}/rest/v1`, token: null, apiKey: secretKey };
}

function postgresConnection(sources: DbSources): PostgresConnection {
  const url = readPostgresUrl(sources);
  const { poolMax, pooler } = readSettings({
    poolMax: optional(sources.postgres?.poolMax ?? UNSET, PoolMax),
    pooler: optional(sources.postgres?.pooler ?? UNSET, PoolerName),
  });
  return { url, poolMax: poolMax ?? DEFAULT_POOL_MAX, pooler: pooler ?? POOLERS[0] };
}

/** The database's settings `sources` give, by the driver they choose; throws when malformed. */
export function readDb(sources: DbSources, supabase: SupabaseFallback): DbSettings {
  const dbOf: { [N in DbDriverName]: () => Extract<DbSettings, { driver: N }> } = {
    postgrest: () => ({ driver: "postgrest", ...postgrestConnection(sources, supabase) }),
    postgres: () => ({ driver: "postgres", ...postgresConnection(sources) }),
  };
  const driver =
    readSettings({ [DB_DRIVER_KEY]: optional(sources.driver, oneOf(DB_DRIVERS)) })[DB_DRIVER_KEY] ??
    DB_DRIVERS[0];
  return dbOf[driver]();
}
