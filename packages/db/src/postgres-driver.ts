import { LoggableError } from "@copypaste/logger/exception";
import { DB_SCHEMA, DbError, type DbDriver, type DbFunction } from "./db-driver.ts";
import { tracedDriver } from "./traced-driver.ts";

/** Runs one statement with `params`, resolving its rows; rejects with the error it raised. */
export type PostgresQuery = (text: string, params: string[]) => Promise<Record<string, unknown>[]>;

/** A function's arguments, by name, with the type each is cast to. */
type Signature = ReadonlyMap<string, string>;

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/** The role every call runs as, as PostgREST runs a secret key's: RLS exempts it alone. */
export const SERVICE_ROLE = "service_role";
const NEEDS_SERVICE_ROLE = "DATABASE_URL's user needs that role, on a connection that keeps it";
/** Postgres's `insufficient_privilege`. */
const INSUFFICIENT_PRIVILEGE = "42501";

const SIGNATURES = `
  select coalesce(
      (select jsonb_object_agg(u.name, format_type(u.type, null))
        from unnest(p.proargnames[1:p.pronargs], p.proargtypes::oid[]) as u(name, type)
        where u.name is not null),
      '{}') as arguments,
    p.proretset as returns_set,
    p.prorettype = 'void'::regtype as returns_void,
    p.proallargtypes is not null as has_out_arguments
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = $1 and p.proname = $2`;

type SignatureRow = {
  /** Each named argument's type, as its cast is written. */
  arguments: Record<string, string>;
  returns_set: boolean;
  returns_void: boolean;
  has_out_arguments: boolean;
};

/**
 * The SQL that calls `fn` with the arguments `names`, read from the JSON object in `$1`, only when
 * it runs as `SERVICE_ROLE`, and names the role it runs as.
 */
function callSql(fn: string, names: string[], signature: Signature): string {
  const call = `${DB_SCHEMA}.${fn}(${names.map((name) => `${name} => a.${name}`).join(", ")})`;
  // In one statement, so no role change can come between the check and the call it guards.
  const result = `case when current_user = '${SERVICE_ROLE}' then to_jsonb(${call}) end`;
  const select = `select ${result} as result, current_user as runs_as`;
  if (names.length === 0) return select;
  const columns = names.map((name) => `${name} ${signature.get(name)}`).join(", ");
  // Sent as text: a client told the parameter is jsonb would encode the JSON again, as a string.
  return `${select} from jsonb_to_record($1::text::jsonb) as a(${columns})`;
}

/**
 * Throws the error a call raised, or for a privilege the connection lacks, a `LoggableError`
 * saying what to fix: `SERVICE_ROLE` holds every privilege a call needs, and a role without them
 * is refused as Postgres parses the call, before `callSql` can check the role it runs as.
 */
function throwCallError(error: unknown): never {
  if ((error as { code?: unknown } | null)?.code === INSUFFICIENT_PRIVILEGE) {
    throw new LoggableError(
      `The database connection lacks a privilege ${SERVICE_ROLE} holds: ${NEEDS_SERVICE_ROLE}`,
      { cause: error },
    );
  }
  throw error;
}

/** The database's error as a `DbError`, when it is one; anything else as it was. */
function asDbError(error: unknown): unknown {
  const { code, message, hint } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    hint?: unknown;
  };
  if (typeof code !== "string" || typeof message !== "string") return error;
  return new DbError({ code, message, hint });
}

/**
 * Reaches a plain Postgres through `query`, calling each function as PostgREST does: as
 * `SERVICE_ROLE` (refused on a connection that isn't), by name, its arguments cast from one JSON
 * object to the types its signature declares, read from the catalog once per function and kept
 * for the life of the process. A call it can't make (no such function, one of a shape it can't
 * call, an argument it doesn't take, a connection not running as `SERVICE_ROLE` or lacking a
 * privilege it holds) throws a `LoggableError`, which says what to fix; the database's refusals
 * throw a `DbError`.
 */
export function createPostgresDriver(query: PostgresQuery): DbDriver {
  const signatures = new Map<string, Promise<Signature>>();

  async function readSignature(fn: string): Promise<Signature> {
    const rows = (await query(SIGNATURES, [DB_SCHEMA, fn])) as SignatureRow[];
    const [row, ...others] = rows;
    if (!row) throw new LoggableError(`No function ${DB_SCHEMA}.${fn}`);
    if (others.length > 0)
      throw new LoggableError(`${DB_SCHEMA}.${fn} has overloads, which calls can't name`);
    // Each would return something other than PostgREST does, or need a call of another shape.
    if (row.returns_set)
      throw new LoggableError(`${DB_SCHEMA}.${fn} returns a set, which calls don't read`);
    if (row.returns_void)
      throw new LoggableError(`${DB_SCHEMA}.${fn} returns nothing, which calls don't read`);
    if (row.has_out_arguments) {
      throw new LoggableError(`${DB_SCHEMA}.${fn} has OUT arguments, which calls don't read`);
    }
    return new Map(Object.entries(row.arguments));
  }

  function signatureOf(fn: string): Promise<Signature> {
    const known = signatures.get(fn);
    if (known) return known;
    const read = readSignature(fn);
    signatures.set(fn, read);
    read.catch(() => signatures.delete(fn));
    return read;
  }

  return tracedDriver({
    async call(fn: DbFunction, args) {
      if (!IDENTIFIER.test(fn)) throw new LoggableError(`Not a function name: ${fn}`);
      try {
        const signature = await signatureOf(fn);
        const named = Object.entries(args as Record<string, unknown>).filter(
          ([, value]) => value !== undefined,
        );
        const names = named.map(([name]) => name);
        const unknown = names.filter((name) => !signature.has(name));
        if (unknown.length > 0) {
          throw new LoggableError(`${DB_SCHEMA}.${fn} takes no argument ${unknown.join(", ")}`);
        }
        const params = names.length === 0 ? [] : [JSON.stringify(Object.fromEntries(named))];
        const [row] = await query(callSql(fn, names, signature), params).catch(throwCallError);
        if (row?.runs_as !== SERVICE_ROLE) {
          throw new LoggableError(
            `The database connection runs as ${String(row?.runs_as)}, not ${SERVICE_ROLE}: ` +
              NEEDS_SERVICE_ROLE,
          );
        }
        return (row.result ?? null) as never;
      } catch (error) {
        throw asDbError(error);
      }
    },
  });
}
