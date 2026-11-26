import postgres from "postgres";
import type { DbDriver } from "./db-driver.ts";
import { createPostgresDriver, SERVICE_ROLE } from "./postgres-driver.ts";
import { DEFAULT_POOL_MAX, type PostgresConnection } from "./settings.ts";

/**
 * The options postgres.js connects with. As PostgREST runs a secret key's calls, the role
 * is set at connect; behind a transaction pooler, which keeps no such setting, DATABASE_URL's
 * user must take it on by default instead (`alter role … set role service_role`).
 */
export function connectionOptions({ poolMax, pooler }: Omit<PostgresConnection, "url">) {
  const transactionPooled = pooler === "transaction";
  return {
    max: poolMax,
    onnotice: () => {},
    // A transaction pooler hands the next statement another connection, which lacks the plan.
    prepare: !transactionPooled,
    // UTC, as Supabase renders timestamps.
    connection: transactionPooled ? { TimeZone: "UTC" } : { role: SERVICE_ROLE, TimeZone: "UTC" },
  } satisfies postgres.Options<Record<string, never>>;
}

/**
 * The driver on a pool of connections to the Postgres at `connection.url`, kept open for the
 * process's life: a server's. A caller that must close the pool takes `connectPostgres`.
 */
export const postgresDb = (connection: Parameters<typeof connectPostgres>[0]): DbDriver =>
  connectPostgres(connection).driver;

/** A pool of connections to the Postgres at `url`, and the driver on it; `end` closes the pool. */
export function connectPostgres({
  url,
  poolMax = DEFAULT_POOL_MAX,
  pooler = "session",
}: Pick<PostgresConnection, "url"> & Partial<PostgresConnection>): {
  driver: DbDriver;
  end: () => Promise<void>;
} {
  const sql = postgres(url, connectionOptions({ poolMax, pooler }));
  return {
    driver: createPostgresDriver((text, params) => sql.unsafe(text, params)),
    end: () => sql.end(),
  };
}
