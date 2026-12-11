import {
  CLIP_EVENTS_TOPIC_CLAIM,
  CLIP_TOPIC_CLAIM,
  CLIP_WATCH_TOPIC_CLAIM,
  LIVE_SYNC_ROLE,
} from "@copypaste/protocol/claims";
import { type CaseClaims, TOPIC_CASES } from "@copypaste/protocol/topic-cases";
import { describe, expect, it } from "vitest";
import { makeClip, sql } from "./live-db.ts";
import { DB_SCHEMA } from "../src/database.ts";

/** Thrown to roll a transaction back once its checks are done. */
class Undone extends Error {}

/** Runs `act` in a transaction rolled back after it, its result kept. */
async function undone<T>(act: (tx: typeof sql) => Promise<T>): Promise<T> {
  let answer: T | undefined;
  await sql
    .begin(async (tx) => {
      answer = await act(tx as unknown as typeof sql);
      throw new Undone();
    })
    .catch((err: unknown) => {
      if (!(err instanceof Undone)) throw err;
    });
  return answer as T;
}

describe("the migrations", () => {
  it("schedule the cleanup with pg_cron every five minutes, at its default batch", async () => {
    const [job] = await sql<{ schedule: string; command: string }[]>`
      select schedule, command from cron.job where jobname = 'copypaste-reclaim-expired'`;
    expect(job).toEqual({
      schedule: "*/5 * * * *",
      // The function's default batch, which the API's daily cleanup runs too.
      command: "select copypaste.reclaim_expired()",
    });
  });

  // For a role that may not maintain a table, VACUUM warns, skips it and succeeds.
  it("schedule the vacuum with pg_cron every night, as the tables' owner", async () => {
    const [job] = await sql<{ schedule: string; username: string }[]>`
      select schedule, username from cron.job where jobname = 'copypaste-vacuum'`;
    const owners = await sql<{ owner: string }[]>`
      select distinct tableowner as owner from pg_tables where schemaname = ${DB_SCHEMA}`;
    expect(owners).toHaveLength(1);
    expect(job).toEqual({ schedule: "32 20 * * *", username: owners[0]?.owner });
  });
});

describe("function privileges", () => {
  it("let only the server call each function, however Supabase grants them by default", async () => {
    const functions = await sql<{ fn: string; trigger: boolean }[]>`
      select p.oid::regprocedure::text as fn, p.prorettype = 'trigger'::regtype as trigger
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = ${DB_SCHEMA} order by 1`;
    expect(functions.length).toBeGreaterThan(0);
    const callers = await sql<{ fn: string; anon: boolean; authed: boolean; server: boolean }[]>`
      select f as fn,
        has_function_privilege('anon', f, 'execute') as anon,
        has_function_privilege('authenticated', f, 'execute') as authed,
        has_function_privilege('service_role', f, 'execute') as server
      from unnest(${functions.map((f) => f.fn)}::text[]) f`;
    for (const { fn, anon, authed, server } of callers) {
      const trigger = functions.find((f) => f.fn === fn)?.trigger;
      // A trigger's function runs only through its trigger, whoever may execute it.
      const serverCalls = trigger ? server : true;
      expect({ fn, anon, authed, server }).toEqual({
        fn,
        anon: false,
        authed: false,
        server: serverCalls,
      });
    }
  });
});

describe("the schema", () => {
  it("leaves public empty on the local stack, for a host's own tables", async () => {
    const [left] = await sql<{ relations: number; functions: number }[]>`
      select
        (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public') as relations,
        (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public') as functions`;
    expect(left).toEqual({ relations: 0, functions: 0 });
  });

  it.each(["anon", "authenticated", LIVE_SYNC_ROLE])("gives %s no use of it", async (role) => {
    const [row] = await sql<{ usage: boolean }[]>`
      select has_schema_privilege(${role}, ${DB_SCHEMA}, 'usage') as usage`;
    expect(row?.usage).toBe(false);
  });
});

describe("tables", () => {
  const PRIVILEGES = ["select", "insert", "update", "delete", "truncate", "references", "trigger"];
  /** Every privilege `role` holds on a table in `DB_SCHEMA`, read in `tx`. */
  const held = (tx: typeof sql, role: string) =>
    tx<{ held: string }[]>`
      select c.relname || ': ' || p as held
      from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(${PRIVILEGES}::text[]) p
      where n.nspname = ${DB_SCHEMA} and c.relkind in ('r', 'p')
        and has_table_privilege(${role}, c.oid, p)`.then((rows) => rows.map((r) => r.held));

  it("have row-level security on, with no policy to let an API role in", async () => {
    const tables = await sql<{ table: string; rls: boolean }[]>`
      select c.relname as table, c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = ${DB_SCHEMA} and c.relkind in ('r', 'p')`;
    expect(tables.length).toBeGreaterThan(0);
    for (const { table, rls } of tables) expect({ table, rls }).toEqual({ table, rls: true });
    expect(await sql`select * from pg_policies where schemaname = ${DB_SCHEMA}`).toHaveLength(0);
  });

  it.each(["anon", "authenticated", LIVE_SYNC_ROLE])(
    "leave %s nothing, however Supabase grants them by default",
    async (role) => {
      expect(await held(sql, role)).toEqual([]);
    },
  );

  it("leave them nothing on a table or sequence made later either", async () => {
    const answer = await undone(async (tx) => {
      await tx.unsafe(`create table ${DB_SCHEMA}.later (id serial)`);
      const sequence = (role: string) =>
        tx<{ ok: boolean }[]>`
          select has_sequence_privilege(${role}, ${`${DB_SCHEMA}.later_id_seq`}, 'usage') as ok`.then(
          ([row]) => row?.ok,
        );
      return {
        api: [...(await held(tx, "anon")), ...(await held(tx, "authenticated"))],
        server: await held(tx, "service_role"),
        sequences: [await sequence("anon"), await sequence("authenticated")],
        serverSequence: await sequence("service_role"),
      };
    });
    expect(answer).toEqual({
      api: [],
      server: expect.arrayContaining(["later: select"]),
      sequences: [false, false],
      serverSequence: true,
    });
  });

  it("show a visitor's token no clip: it may not even read the table", async () => {
    await makeClip();
    const refused = await undone(async (tx) => {
      await tx.unsafe(`set local role ${LIVE_SYNC_ROLE}`);
      return tx.unsafe(`select * from ${DB_SCHEMA}.clips`).then(
        () => null,
        (err: { code?: string }) => err.code,
      );
    });
    expect(refused).toBe("42501");
  });
});

describe("realtime channel policies", () => {
  /** A token's claims: the channel it talks on, the events channel it hears, one it watches. */
  type Claims = CaseClaims | null;

  /**
   * Runs `act` on `topic` as a client holding a token with `claims`, in a transaction rolled back
   * after it, the server having sent a message of `extension` on `serverSent` when named; false on
   * an RLS refusal.
   */
  async function asClient(
    claims: Claims,
    topic: string,
    act: (tx: typeof sql) => Promise<boolean>,
    serverSent?: string,
    role = LIVE_SYNC_ROLE,
    extension = "broadcast",
  ) {
    return undone(async (tx) => {
      if (serverSent) {
        await tx`
          insert into realtime.messages (topic, extension, private)
          values (${serverSent}, ${extension}, true)`;
      }
      const jwt = claims
        ? {
            role,
            ...(claims.topic ? { [CLIP_TOPIC_CLAIM]: claims.topic } : {}),
            ...(claims.eventsTopic ? { [CLIP_EVENTS_TOPIC_CLAIM]: claims.eventsTopic } : {}),
            ...(claims.watchTopic ? { [CLIP_WATCH_TOPIC_CLAIM]: claims.watchTopic } : {}),
          }
        : {};
      await tx`select set_config('request.jwt.claims', ${JSON.stringify(jwt)}, true)`;
      await tx`select set_config('realtime.topic', ${topic}, true)`;
      await tx.unsafe(`set local role ${role}`);
      return act(tx).catch((err: { code?: string }) => {
        // Only a row-level security refusal counts; any other error is a broken test.
        if (err.code === "42501") return false;
        throw err;
      });
    });
  }

  const sendAs = (claims: Claims, topic: string, extension = "broadcast", role?: string) =>
    asClient(
      claims,
      topic,
      async (tx) => {
        await tx`
          insert into realtime.messages (topic, extension, private)
          values (${topic}, ${extension}, true)`;
        return true;
      },
      undefined,
      role,
    );

  /** Whether a client with `claims` would hear a message of `extension` sent on `topic`. */
  const hears = (claims: Claims, topic: string, role?: string, extension = "broadcast") =>
    asClient(
      claims,
      topic,
      async (tx) => (await tx`select 1 from realtime.messages where topic = ${topic}`).length > 0,
      topic,
      role,
      extension,
    );

  // The same table CopyPaste's realtime server's rule runs (packages/protocol/src/claims.test.ts).
  it.each(TOPIC_CASES)("$name: $admitted", async ({ claims, topic, act, admitted }) => {
    if (act === "receive") {
      expect(await hears(claims, topic)).toBe(admitted);
      return;
    }
    if (act === "hearPresence") {
      expect(await hears(claims, topic, undefined, "presence")).toBe(admitted);
      return;
    }
    expect(await sendAs(claims, topic, "broadcast")).toBe(admitted);
    expect(await sendAs(claims, topic, "presence")).toBe(admitted);
  });

  it("admit a host's signed-in user to no clip channel, even with a token's claims", async () => {
    const both = { topic: "clip-a", eventsTopic: "clip-events-a" };
    expect(await hears(both, "clip-a", "authenticated")).toBe(false);
    expect(await hears(both, "clip-events-a", "authenticated")).toBe(false);
    expect(await sendAs(both, "clip-a", "broadcast", "authenticated")).toBe(false);
  });

  it("refuse other Realtime features", async () => {
    const both = { topic: "clip-a", eventsTopic: "clip-events-a" };
    expect(await sendAs(both, "clip-a", "postgres_changes")).toBe(false);
  });
});

describe("the live-sync token's role", () => {
  it("may be taken on through authenticated, as Realtime on Supabase's platform can", async () => {
    const [row] = await sql<{ may: boolean }[]>`
      select pg_has_role('authenticated', ${LIVE_SYNC_ROLE}, 'set') as may`;
    expect(row?.may).toBe(true);
  });

  it("lends a host's signed-in users none of its rights", async () => {
    const [row] = await sql<{ rights: boolean }[]>`
      select pg_has_role('authenticated', ${LIVE_SYNC_ROLE}, 'usage') as rights`;
    expect(row?.rights).toBe(false);
  });

  it("reads none of Storage's objects, which a host's own policies guard", async () => {
    const refused = await undone(async (tx) => {
      await tx.unsafe(`set local role ${LIVE_SYNC_ROLE}`);
      return tx`select 1 from storage.objects`.then(
        () => null,
        (err: { code?: string }) => err.code,
      );
    });
    expect(refused).toBe("42501");
  });
});
