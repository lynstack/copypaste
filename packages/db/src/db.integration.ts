import { KDF_ITERATIONS } from "@copypaste/core/limits";
import { localStack } from "@copypaste/local-stack";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectPostgres } from "./connect-postgres.ts";
import { DbError, type DbDriver } from "./db-driver.ts";
import { migrateDatabase } from "./migrate.ts";
import { postgrestDb } from "./postgrest-driver.ts";
import { DB_URL, freshDatabaseUrl, sql } from "../integration/live-db.ts";

// The contract of `DbDriver`: every function the server calls answers the same on every driver,
// run here against the local stack (`pnpm test:db`). The same steps run on Supabase's REST API,
// on its database through the postgres driver, and on a fresh standalone database migrated by
// `pnpm db:migrate`'s code; their answers, with ids and times named by their first appearance,
// must match.

type Step = { name: string; answer: unknown };

/** What to close after the tests, in order: the pools, then the roles they logged in as. */
const ended: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const end of ended) await end();
});

/** The answer of the call, or the error it raised, as the steps record them. */
async function answerOf(call: Promise<unknown>): Promise<unknown> {
  return call.catch((error: unknown) => {
    if (!(error instanceof DbError)) throw error;
    return { error: { code: error.code, message: error.message, hint: error.hint } };
  });
}

/** Every function the server calls, in an order that reaches each of its outcomes once. */
async function runSteps(db: DbDriver): Promise<Step[]> {
  const run = crypto.randomUUID().slice(0, 8);
  const steps: Step[] = [];
  const step = async <T>(name: string, call: Promise<T>) => {
    const answer = await answerOf(call);
    steps.push({ name, answer: JSON.parse(JSON.stringify(answer).replaceAll(run, "<run>")) });
    return answer as T;
  };
  const key = () => crypto.randomUUID();
  // Every time a call takes is pinned to the run's start, so two never meet by chance in one run.
  const started = Date.now();
  const at = (seconds: number) => new Date(started + seconds * 1000).toISOString();
  const newClip = (slug: string, burn: boolean, idempotencyKey: string | null) =>
    db.call("create_clip", {
      p_slug: `contract-${run}-${slug}`,
      p_content: "hello",
      p_crdt_state: null,
      p_crdt_snapshot: null,
      p_last_save_id: null,
      p_encrypted: false,
      p_salt: null,
      p_key_check: null,
      p_key_kind: null,
      p_kdf_iterations: null,
      p_burn_after_read: burn,
      p_owner_token_hash: "hash",
      p_expires_at: at(3600),
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
    }) as Promise<{ id: string; slug: string; created_at: string; version: number }>;

  const createKey = key();
  const clip = await step("create_clip", newClip("a", false, createKey));
  await step("create_clip on a taken name", newClip("a", false, null));
  await step("find_applied_request", db.call("find_applied_request", { p_key: createKey }));
  await step("find_applied_request, none", db.call("find_applied_request", { p_key: key() }));
  await step("find_and_renew_clip", db.call("find_and_renew_clip", { p_slug: clip.slug }));
  await step(
    "find_and_renew_clip held",
    db.call("find_and_renew_clip", {
      p_slug: clip.slug,
      p_created_at: clip.created_at,
      p_version: 1,
    }),
  );
  await step(
    "find_and_renew_clip, free name",
    db.call("find_and_renew_clip", { p_slug: `contract-${run}-free` }),
  );
  await step("find_clip_without_text", db.call("find_clip_without_text", { p_slug: clip.slug }));
  const change = { content: "changed", last_save_id: key() };
  await step(
    "update_clip_at_version",
    db.call("update_clip_at_version", { p_clip_id: clip.id, p_version: 1, p_change: change }),
  );
  await step(
    "update_clip_at_version, moved",
    db.call("update_clip_at_version", { p_clip_id: clip.id, p_version: 1, p_change: change }),
  );
  const fileId = key();
  const file = { p_clip_id: clip.id, p_burn_after_read: false, p_file_id: fileId };
  await step(
    "register_clip_file_as_authorized",
    db.call("register_clip_file_as_authorized", {
      ...file,
      p_storage_path: `${clip.id}/${fileId}`,
      p_upload_path: `${clip.id}/${fileId}.upload`,
      p_name: "n",
      p_mime: "text/plain",
      p_size: 5,
      p_max_files: 2,
      p_link_window: "900 seconds",
      p_confirm_by: at(1800),
      p_upload_window: "86400 seconds",
      p_salt: null,
      p_max_stored_bytes: 1_000_000_000_000,
      p_idempotency_key: key(),
    }),
  );
  const copyPath = `${clip.id}/${fileId}.${key()}`;
  await step(
    "begin_clip_file_copy_as_authorized",
    db.call("begin_clip_file_copy_as_authorized", {
      ...file,
      p_copy_path: copyPath,
      p_copy_window: "3600 seconds",
    }),
  );
  const confirmed = await step(
    "confirm_clip_file_as_authorized",
    db.call("confirm_clip_file_as_authorized", {
      ...file,
      p_storage_path: copyPath,
      p_size: 5,
      p_file_days: 7,
    }) as Promise<{ version: number }>,
  );
  await step(
    "update_clip_at_version, refused",
    db.call("update_clip_at_version", {
      p_clip_id: clip.id,
      p_version: confirmed.version,
      p_change: {
        encrypted: true,
        salt: "salt",
        key_check: "check",
        key_kind: "passphrase",
        kdf_iterations: KDF_ITERATIONS,
      },
    }),
  );
  await step(
    "append_clip_update_as_authorized",
    db.call("append_clip_update_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_salt: null,
      p_after: confirmed.version,
      p_update: "AQID",
      p_max_updates: 10,
      p_max_bytes: 1000,
    }),
  );
  await step("find_clip_catch_up", db.call("find_clip_catch_up", { p_clip_id: clip.id }));
  await step(
    "remove_pending_clip_file_as_authorized, confirmed",
    db.call("remove_pending_clip_file_as_authorized", file),
  );
  await step("remove_clip_file_as_authorized", db.call("remove_clip_file_as_authorized", file));
  const burning = await newClip("b", true, null);
  await step(
    "burn_clip",
    db.call("burn_clip", {
      p_clip_id: burning.id,
      p_expect_salt: null,
      p_delete_after: at(7200),
    }),
  );
  await step("delete_expired_clip, live", db.call("delete_expired_clip", { p_clip_id: clip.id }));
  await step(
    "delete_clip_as_authorized",
    db.call("delete_clip_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_delete_after: at(0),
    }),
  );
  // These read or change what every clip shares, so a batch of none answers the same everywhere.
  await step("reclaim_expired", db.call("reclaim_expired", { p_limit: 0 }));
  await step("claim_due_storage_objects", db.call("claim_due_storage_objects", { p_limit: 0 }));
  await step(
    "forget_storage_objects",
    db.call("forget_storage_objects", { p_paths: [`contract/${key()}`] }),
  );
  const size = await db.call("database_size_bytes", {});
  steps.push({ name: "database_size_bytes", answer: typeof size });
  return steps;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?\+00:00$/;

/** The steps with each id and time named by the order it first appears, so runs compare. */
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
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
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
  // Away from UTC, which Supabase renders timestamps in, so the driver must ask for it.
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
        name: "update_clip_at_version, refused",
        answer: {
          error: {
            code: "PT409",
            message: "Remove attached files before changing encryption",
            hint: "filesBlockEncryption",
          },
        },
      },
    ]);
    expect(runs.supabase).toHaveLength(25);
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
      withoutRoleDefault.driver.call("find_and_renew_clip", { p_slug: "x" }),
    ).rejects.toThrow(/^The database connection runs as contract_app_\w+, not service_role/);
  });
});
