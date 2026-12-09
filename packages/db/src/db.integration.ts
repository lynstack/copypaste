import { localStack } from "@copypaste/local-stack";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectPostgres } from "./connect-postgres.ts";
import { migrateDatabase } from "./migrate.ts";
import { postgrestDb } from "./postgrest-driver.ts";
import { DB_URL, freshDatabaseUrl, sql } from "../integration/live-db.ts";
import { runSteps, type Step } from "./test/driver-steps.ts";

// The contract of `DbDriver`: every function the server calls returns the same on every driver,
// run here against the local stack (`pnpm test:db`). The same steps run on Supabase's REST API,
// on its database through the postgres driver, and on a fresh standalone database migrated by
// `pnpm db:migrate`'s code; their results, with ids and times named by their first appearance,
// must match.

/** What to close after the tests, in order: the pools, then the roles they logged in as. */
const ended: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const end of ended) await end();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?\+00:00$/;

/**
 * The steps with each id and time named by the order it first appears, so runs compare, and each
 * file's and slot's `seq`, numbered across every clip of the database (`clip_files`,
 * `clip_key_slots`).
 */
function named(steps: Step[]): Step[] {
  const seen = new Map<string, string>();
  const name = (value: string, kind: string) => {
    if (!seen.has(value)) seen.set(value, `<${kind} ${seen.size + 1}>`);
    return seen.get(value);
  };
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (UUID.test(value)) return name(value, "id");
      if (TIME.test(value)) return name(value, "time");
      // A storage path: the clip's id, then the file's, and a confirmation's copy after a dot.
      const parts = value.split(/[/.]/);
      if (parts.every((part) => UUID.test(part))) {
        return value.replace(/[^/.]+/g, (part) => name(part, "id") ?? part);
      }
      return value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") {
      const numbered = "storage_path" in value ? "file" : "slot_id" in value ? "slot" : null;
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          numbered && k === "seq" ? name(`${numbered} ${String(v)}`, `${numbered} seq`) : walk(v),
        ]),
      );
    }
    return value;
  };
  return steps.map((step) => ({ name: step.name, answer: walk(step.answer) }));
}

const runs: Record<string, Step[]> = {};
/** A transaction pooler's connection for a user that doesn't take on service_role by itself. */
let withoutRoleDefault: ReturnType<typeof connectPostgres>;

/**
 * `url` as a login role that may only become service_role, as an app's own database user would
 * be: neither a superuser nor exempt from RLS, so only the driver's role makes its calls work.
 */
async function asAppUser(url: string, { roleByDefault = false } = {}): Promise<string> {
  const user = `contract_app_${crypto.randomUUID().slice(0, 8)}`;
  const password = crypto.randomUUID();
  await sql.unsafe(`create role ${user} login password '${password}' in role service_role`);
  // As docs/database.md has a transaction pooler's user take the role on.
  if (roleByDefault) await sql.unsafe(`alter role ${user} set role service_role`);
  ended.push(() => sql.unsafe(`drop role if exists ${user}`).then(() => undefined));
  const login = new URL(url);
  login.username = user;
  login.password = password;
  return login.href;
}

beforeAll(async () => {
  const api = localStack("supabase").supabase;
  if (!api) throw new Error("The Supabase stack has no API");
  const supabase = postgrestDb({ url: `${api.url}/rest/v1`, token: null, apiKey: api.secretKey });
  // As a PostgREST of one's own is called: its JWT alone, past any gateway.
  const jwtAlone = postgrestDb({ url: api.restUrl, token: api.serviceRoleJwt, apiKey: null });
  const onSupabase = connectPostgres({ url: await asAppUser(DB_URL) });
  const standaloneUrl = await freshDatabaseUrl();
  // Away from UTC, which Supabase's sessions are in, so the functions must give their times in it.
  const standaloneName = new URL(standaloneUrl).pathname.slice(1);
  await sql.unsafe(`alter database ${standaloneName} set timezone to 'Asia/Ho_Chi_Minh'`);
  await migrateDatabase(standaloneUrl);
  const standalone = connectPostgres({ url: await asAppUser(standaloneUrl) });
  const pooled = connectPostgres({
    url: await asAppUser(standaloneUrl, { roleByDefault: true }),
    pooler: "transaction",
  });
  withoutRoleDefault = connectPostgres({
    url: await asAppUser(standaloneUrl),
    pooler: "transaction",
  });
  ended.unshift(onSupabase.end, standalone.end, pooled.end, withoutRoleDefault.end);

  runs.supabase = await runSteps(supabase);
  runs["postgrest with a JWT alone"] = await runSteps(jwtAlone);
  runs["postgres on Supabase"] = await runSteps(onSupabase.driver);
  runs["postgres on a standalone database"] = await runSteps(standalone.driver);
  runs["postgres behind a transaction pooler"] = await runSteps(pooled.driver);
});

describe("the database drivers", () => {
  it("answer every call on Supabase's REST API with no error but the refusal", () => {
    const errors = (runs.supabase ?? []).filter(
      (step) => typeof step.answer === "object" && step.answer !== null && "error" in step.answer,
    );
    expect(errors).toEqual([
      {
        name: "rekey_clip_as_authorized, refused",
        answer: {
          error: {
            code: "PT409",
            message: "Remove attached files before changing encryption",
            hint: "filesBlockEncryption",
          },
        },
      },
    ]);
    expect(runs.supabase).toHaveLength(34);
  });

  it.each([
    "postgrest with a JWT alone",
    "postgres on Supabase",
    "postgres on a standalone database",
    "postgres behind a transaction pooler",
  ])("answer each call through %s as through Supabase's REST API", (driver) => {
    expect(named(runs[driver] ?? [])).toEqual(named(runs.supabase ?? []));
  });

  it("refuse, behind a transaction pooler, a user that doesn't take on service_role itself", async () => {
    await expect(
      withoutRoleDefault.driver.call("find_and_renew_clip", {
        p_slug: "x",
        p_write_proof_hashes: [],
      }),
    ).rejects.toThrow(/^The database connection runs as contract_app_\w+, not service_role/);
  });
});
