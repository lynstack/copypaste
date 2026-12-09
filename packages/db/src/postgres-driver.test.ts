import { LoggableError } from "@copypaste/logger/exception";
import { recordSpans } from "@copypaste/vitest-config/tracing";
import { beforeEach, describe, expect, it } from "vitest";
import { DbError, type DbFunction } from "./db-driver.ts";
import { createPostgresDriver, type PostgresQuery } from "./postgres-driver.ts";
import { keySlot, db as testDb, setupMigratedDb, WRAPPED_KEY } from "../tests/test-db.ts";

// The driver against the migrated schema on PGlite: each call as the server makes it.

setupMigratedDb();

// As the driver's connection does; the test's transaction ends it.
beforeEach(() => testDb.exec("set local role service_role"));

/** The driver on the test's database, and the statements it sent, in order. */
function driver() {
  const sent: string[] = [];
  const query: PostgresQuery = async (text, params) => {
    sent.push(text);
    return (await testDb.query<Record<string, unknown>>(text, params)).rows;
  };
  return { db: createPostgresDriver(query), sent };
}

const NEW_CLIP = {
  p_slug: "driver-clip",
  p_content: "hello",
  p_crdt_state: null,
  p_crdt_snapshot: null,
  p_last_save_id: null,
  p_encrypted: false,
  p_key_id: null,
  p_write_proof_hash: null,
  p_key_slots: null,
  p_burn_after_read: false,
  p_owner_token_hash: "hash",
  p_expires_at: "2999-01-01T00:00:00.000Z",
};

const signatureReads = (sent: string[]) => sent.filter((text) => text.includes("pg_proc")).length;

describe("createPostgresDriver", () => {
  it("makes each call a span (tracedDriver)", async () => {
    const { db } = driver();
    const { spans } = await recordSpans(() =>
      db.call("find_and_renew_clip", { p_slug: "driver-clip", p_write_proof_hashes: [] }),
    );
    expect(spans.map((span) => span.name)).toEqual(["find_and_renew_clip"]);
  });

  it("calls a function by its arguments' names, those left out taking their defaults", async () => {
    const { db } = driver();
    const made = (await db.call("create_clip", NEW_CLIP)) as { id: string; version: number };
    expect(made).toMatchObject({ slug: "driver-clip", version: 1, expires_at: expect.any(String) });
    const found = await db.call("find_and_renew_clip", {
      p_slug: "driver-clip",
      p_write_proof_hashes: [],
    });
    expect(found).toMatchObject({ held: false, clip: { id: made.id, content: "hello" } });
  });

  it("casts each argument to its type: uuid, int, timestamptz, interval, jsonb and text[]", async () => {
    const { db } = driver();
    const made = (await db.call("create_clip", NEW_CLIP)) as { id: string };
    const fileId = "77777777-7777-4777-8777-777777777777";
    const registered = await db.call("register_clip_file_as_authorized", {
      p_clip_id: made.id,
      p_burn_after_read: false,
      p_file_id: fileId,
      p_storage_path: `${made.id}/${fileId}`,
      p_upload_path: `${made.id}/${fileId}.upload`,
      p_name: "n",
      p_mime: "text/plain",
      p_size: 5,
      p_max_files: 2,
      p_link_window: "900 seconds",
      p_confirm_by: "2999-01-01T00:00:00.000Z",
      p_upload_window: "86400 seconds",
      p_key_id: null,
      p_wrapped_key: null,
      p_max_stored_bytes: 1_000_000,
    });
    expect(registered).toBe("ok");
    const changed = await db.call("update_clip_at_version", {
      p_clip_id: made.id,
      p_version: 1,
      p_change: { burn_after_read: true },
    });
    expect(changed).toMatchObject({ id: made.id, version: 2, burn_after_read: true });
    await expect(db.call("forget_storage_objects", { p_paths: ["a", "b"] })).resolves.toBe(0);
  });

  it("leaves out an argument given as undefined, so the function takes its default", async () => {
    const { db, sent } = driver();
    await expect(db.call("reclaim_expired", { p_limit: undefined })).resolves.toBe(0);
    expect(sent.at(-1)).toBe(
      "select case when current_user = 'service_role' then " +
        "to_jsonb(copypaste.reclaim_expired()) end as result, current_user as runs_as",
    );
  });

  it("calls a function that takes no arguments, giving its value as JSON", async () => {
    const { db } = driver();
    await expect(db.call("database_size_bytes", {})).resolves.toEqual(expect.any(Number));
    await expect(db.call("count_due_storage_objects", {})).resolves.toBe(0);
  });

  it("gives an array a function returns as a JSON array", async () => {
    const { db } = driver();
    await expect(db.call("claim_due_storage_objects", { p_limit: 1 })).resolves.toEqual([]);
  });

  it("gives null where the function returns null", async () => {
    const { db } = driver();
    await expect(
      db.call("find_and_renew_clip", { p_slug: "never-made", p_write_proof_hashes: [] }),
    ).resolves.toBeNull();
  });

  it("raises the database's refusal as a DbError, with its code and hint", async () => {
    const { db } = driver();
    const made = (await db.call("create_clip", NEW_CLIP)) as { id: string };
    const { rows } = await testDb.query<{ id: string }>(
      `insert into clip_files
         (clip_id, storage_path, name, mime, size, uploaded, confirm_by, expires_at)
       values ($1::uuid, $1::text || '/f', 'f', 'text/plain', 1, true, now(), now() + interval '1 day')
       returning id`,
      [made.id],
    );
    // Encryption turned on with a live file: the clips' trigger refuses it.
    const refusal = await db
      .call("rekey_clip_as_authorized", {
        p_clip_id: made.id,
        p_burn_after_read: false,
        p_version: 1,
        p_expect_key_id: null,
        p_expect_slot_ids: [],
        p_change: { content: "x", crdt_state: null, crdt_snapshot: null, last_save_id: null },
        p_new_key_id: "keyid",
        p_write_proof_hash: "0".repeat(64),
        p_key_slots: [keySlot("passphrase")],
        p_file_keys: Object.fromEntries(rows.map((f) => [f.id, WRAPPED_KEY])),
        p_links: [],
      })
      .catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(DbError);
    expect(refusal).toMatchObject({
      code: "PT409",
      message: "Remove attached files before changing encryption",
      hint: "filesBlockEncryption",
    });
  });

  it("refuses an answer from a connection that doesn't run as service_role", async () => {
    await testDb.exec("reset role");
    const { db } = driver();
    const call = db.call("find_and_renew_clip", { p_slug: "a", p_write_proof_hashes: [] });
    await expect(call).rejects.toThrow(
      "The database connection runs as postgres, not service_role: DATABASE_URL's user needs " +
        "that role, on a connection that keeps it",
    );
    await expect(call).rejects.toBeInstanceOf(LoggableError);
  });

  it("makes no call on a connection that doesn't run as service_role", async () => {
    await testDb.exec("reset role");
    const { db } = driver();
    await expect(db.call("create_clip", NEW_CLIP)).rejects.toThrow(
      "The database connection runs as postgres, not service_role",
    );
    const { rows } = await testDb.query("select count(*)::int as clips from copypaste.clips");
    expect(rows).toEqual([{ clips: 0 }]);
  });

  it.each([
    ["a member of service_role that doesn't inherit it", "noinherit in role service_role"],
    ["a role that isn't service_role's member", ""],
  ])(
    "says what to fix on a connection as %s, which may not reach the schema",
    async (_, membership) => {
      await testDb.exec(
        `reset role; create role driver_user ${membership}; set local role driver_user`,
      );
      const { db } = driver();
      const call = db.call("create_clip", NEW_CLIP);
      await expect(call).rejects.toThrow(
        "The database connection lacks a privilege service_role holds: DATABASE_URL's user " +
          "needs that role, on a connection that keeps it",
      );
      await expect(call).rejects.toBeInstanceOf(LoggableError);
    },
  );

  it("reads each function's signature once", async () => {
    const { db, sent } = driver();
    await db.call("find_and_renew_clip", { p_slug: "a", p_write_proof_hashes: [] });
    await db.call("find_and_renew_clip", { p_slug: "b", p_write_proof_hashes: [] });
    await db.call("find_clip_without_text", { p_slug: "a" });
    expect(signatureReads(sent)).toBe(2);
  });

  const refusals: Record<string, { fn: string; args: object; error: string }> = {
    "a name that isn't an identifier": {
      fn: "find_and_renew_clip(); drop table clips",
      args: {},
      error: "Not a function name: find_and_renew_clip(); drop table clips",
    },
    "a function the schema doesn't have": {
      fn: "nope",
      args: {},
      error: "No function copypaste.nope",
    },
    "an argument the function doesn't take": {
      fn: "find_and_renew_clip",
      args: { p_slug: "a", p_nope: 1, p_other: 2 },
      error: "copypaste.find_and_renew_clip takes no argument p_nope, p_other",
    },
  };

  it.each(Object.entries(refusals))("refuses %s, sending no call", async (_case, refusal) => {
    const { db, sent } = driver();
    const call = db.call(refusal.fn as DbFunction, refusal.args as never);
    await expect(call).rejects.toThrow(refusal.error);
    await expect(call).rejects.toBeInstanceOf(LoggableError);
    expect(sent.filter((text) => text.includes("to_jsonb"))).toEqual([]);
  });

  it.each([
    [
      "has overloads",
      "create function copypaste.twice(a int) returns int language sql as 'select a'; create function copypaste.twice(a text) returns text language sql as 'select a'",
    ],
    [
      "returns a set",
      "create function copypaste.twice() returns setof int language sql as 'select 1'",
    ],
    ["returns nothing", "create function copypaste.twice() returns void language sql as ''"],
    [
      "has OUT arguments",
      "create function copypaste.twice(a int, out b int) language sql as 'select a'",
    ],
  ])("refuses a function that %s", async (reason, definition) => {
    await testDb.exec(`reset role; ${definition}; set local role service_role`);
    const { db } = driver();
    const call = db.call("twice" as DbFunction, {} as never);
    await expect(call).rejects.toThrow(`copypaste.twice ${reason}`);
    await expect(call).rejects.toBeInstanceOf(LoggableError);
  });

  it("calls only the app's schema, never a host's function of the same name in public", async () => {
    await testDb.exec(
      "reset role; create function public.twice() returns int language sql as 'select 2'; " +
        "set local role service_role",
    );
    const { db } = driver();
    await expect(db.call("twice" as DbFunction, {} as never)).rejects.toThrow(
      "No function copypaste.twice",
    );
  });

  it("reads a signature again after reading it failed", async () => {
    const { db, sent } = driver();
    const unknown = "nope" as DbFunction;
    await expect(db.call(unknown, {} as never)).rejects.toThrow("No function copypaste.nope");
    await expect(db.call(unknown, {} as never)).rejects.toThrow("No function copypaste.nope");
    expect(signatureReads(sent)).toBe(2);
  });

  it.each([
    ["an Error with no code", new Error("socket closed")],
    ["a code with no message", { code: "XX000" }],
    ["a string", "socket closed"],
    ["null", null],
  ])("passes on what isn't the database's error as it is: %s", async (_case, lost) => {
    const db = createPostgresDriver(() => Promise.reject(lost));
    await expect(
      db.call("find_and_renew_clip", { p_slug: "a", p_write_proof_hashes: [] }),
    ).rejects.toBe(lost);
  });
});
