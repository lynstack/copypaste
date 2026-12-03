import { PostgrestClient } from "@supabase/postgrest-js";
import type { Database } from "./database.ts";
import { DB_SCHEMA, DbError, type DbDriver } from "./db-driver.ts";
import type { PostgrestConnection } from "./settings.ts";
import { tracedDriver } from "./traced-driver.ts";

/**
 * postgrest-js gives every error it makes a `code`, empty for a request that got no response; a
 * body it passes on without one came from a gateway, whose page can echo what the request named.
 */
const UNSTRUCTURED_RESPONSE = {
  code: "",
  message: "The database answered with an error that names no code",
};

/** The client's error as a `DbError`, a gateway's page never kept as its message. */
function asDbError(error: { code?: unknown; message: string; hint?: unknown }): DbError {
  if (typeof error.code !== "string") return new DbError(UNSTRUCTURED_RESPONSE);
  return new DbError({ code: error.code, message: error.message, hint: error.hint });
}

/**
 * Reaches the database through PostgREST as `service_role`, which bypasses RLS: only ever on the
 * server. The API must expose `DB_SCHEMA`.
 */
export function postgrestDb({ url, token, apiKey }: PostgrestConnection): DbDriver {
  const client = new PostgrestClient<Database, Record<string, never>, typeof DB_SCHEMA>(url, {
    headers: {
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
      ...(apiKey === null ? {} : { apikey: apiKey }),
    },
    schema: DB_SCHEMA,
  });
  return tracedDriver({
    async call(fn, args) {
      const { data, error, status } = await client.rpc(fn, args);
      if (error) throw asDbError(error);
      // postgrest-js gives no error for a failure whose body is `null`.
      if (status >= 400) throw new DbError(UNSTRUCTURED_RESPONSE);
      return data;
    },
  });
}
