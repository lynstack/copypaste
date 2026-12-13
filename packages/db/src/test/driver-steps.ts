import { ENTRY_KEY, keySlot, PROOF_HASH, WRAPPED_KEY } from "../../tests/test-db.ts";
import { DbError, type DbDriver } from "../db-driver.ts";

// The steps of `DbDriver`'s contract (`db.integration.ts`): every function the server calls, run
// on one driver.

/** A call's name and what it returned, or the error it raised. */
export type Step = { name: string; answer: unknown };

/** The result of the call, or the error it raised, as the steps record them. */
async function answerOf(call: Promise<unknown>): Promise<unknown> {
  return call.catch((error: unknown) => {
    if (!(error instanceof DbError)) throw error;
    return { error: { code: error.code, message: error.message, hint: error.hint } };
  });
}

/** Every function the server calls, in an order that reaches each of its outcomes once. */
export async function runSteps(db: DbDriver): Promise<Step[]> {
  const run = crypto.randomUUID().slice(0, 8);
  const steps: Step[] = [];
  /** Records a step's answer, the run's own id out of it. */
  const record = (name: string, answer: unknown) =>
    steps.push({ name, answer: JSON.parse(JSON.stringify(answer).replaceAll(run, "<run>")) });
  const step = async <T>(name: string, call: Promise<T>) => {
    const answer = await answerOf(call);
    record(name, answer);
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
      p_key_id: null,
      p_write_proof_hash: null,
      p_key_slots: null,
      p_burn_after_read: burn,
      p_owner_token_hash: "hash",
      p_expires_at: at(3600),
      ...(idempotencyKey ? { p_idempotency_key: idempotencyKey } : {}),
    }) as Promise<{ id: string; slug: string; created_at: string; version: number }>;

  const createKey = key();
  const clip = await step("create_clip", newClip("a", false, createKey));
  await step("create_clip on a taken name", newClip("a", false, null));
  await step(
    "find_and_count_applied_request",
    db.call("find_and_count_applied_request", { p_key: createKey }),
  );
  await step(
    "find_and_count_applied_request, none",
    db.call("find_and_count_applied_request", { p_key: key() }),
  );
  const find = (slug: string, held = {}) =>
    db.call("find_and_renew_clip", { p_slug: slug, p_write_proof_hashes: [], ...held });
  await step("find_and_renew_clip", find(clip.slug));
  const held = { p_created_at: clip.created_at, p_version: 1 };
  await step("find_and_renew_clip held", find(clip.slug, held));
  await step("find_and_renew_clip, free name", find(`contract-${run}-free`));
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
  const file = { p_clip_id: clip.id, p_burn_after_read: false, p_key_id: null, p_file_id: fileId };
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
      p_wrapped_key: null,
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
    "rekey_clip_as_authorized, refused",
    db.call("rekey_clip_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_version: confirmed.version,
      p_expect_key_id: null,
      p_expect_slot_ids: [],
      p_change: { content: "sealed", crdt_state: null, crdt_snapshot: null, last_save_id: null },
      p_new_key_id: "keyid",
      p_write_proof_hash: PROOF_HASH,
      p_key_slots: [keySlot("passphrase")],
      p_file_keys: { [fileId]: WRAPPED_KEY },
      p_links: [],
      p_entry_key: ENTRY_KEY,
    }),
  );
  await step(
    "append_clip_update_as_authorized",
    db.call("append_clip_update_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_key_id: null,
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
  const keyed = await newClip("k", false, null);
  await step(
    "rekey_clip_as_authorized",
    db.call("rekey_clip_as_authorized", {
      p_clip_id: keyed.id,
      p_burn_after_read: false,
      p_version: 1,
      p_expect_key_id: null,
      p_expect_slot_ids: [],
      p_change: { content: "sealed", crdt_state: null, crdt_snapshot: null, last_save_id: null },
      p_new_key_id: "contract-key",
      p_write_proof_hash: PROOF_HASH,
      p_key_slots: [keySlot("passphrase")],
      p_file_keys: {},
      p_links: [],
      p_entry_key: ENTRY_KEY,
      p_idempotency_key: key(),
    }),
  );
  await step(
    "add_key_slot_as_authorized",
    db.call("add_key_slot_as_authorized", {
      p_clip_id: keyed.id,
      p_burn_after_read: false,
      p_expect_key_id: "contract-key",
      p_slot: keySlot("link"),
    }),
  );
  const burning = await newClip("b", true, null);
  await step(
    "burn_on_reveal",
    db.call("burn_on_reveal", {
      p_clip_id: burning.id,
      p_expect_key_id: null,
      p_delete_after: at(7200),
    }),
  );
  const tokenHash = key().replaceAll("-", "").repeat(2);
  const linked = await step(
    "add_clip_link_as_authorized",
    db.call("add_clip_link_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_key_id: null,
      p_link: {
        link_id: crypto.randomUUID(),
        kind: "read",
        token_hash: tokenHash,
        secret: "AbC_-9xyzXYZ0123456789",
      },
      p_max_links: 1,
      p_idempotency_key: key(),
    }),
  );
  await step(
    "find_and_renew_clip_by_link",
    db.call("find_and_renew_clip_by_link", {
      p_token_hash: tokenHash,
      p_renewing_kinds: ["read"],
      p_with_text: false,
    }),
  );
  const writeLinkId = crypto.randomUUID();
  await step(
    "add_clip_link_as_authorized, a write-only link",
    db.call("add_clip_link_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_key_id: null,
      p_link: {
        link_id: writeLinkId,
        kind: "write",
        token_hash: key().replaceAll("-", "").repeat(2),
        secret: "AbC_-9xyzXYZ0123456789",
      },
      p_max_links: 1,
      p_idempotency_key: key(),
    }),
  );
  // An entry's seq counts every entry the database ever held, so each run's is its own: the steps
  // record that it is a number.
  const sent = (await db.call("send_clip_entry_as_authorized", {
    p_clip_id: clip.id,
    p_burn_after_read: false,
    p_key_id: null,
    p_link_id: writeLinkId,
    p_entry: "sent in",
    p_max_entries: 10,
    p_max_bytes: 1000,
    p_idempotency_key: key(),
  })) as { seq: number };
  record("send_clip_entry_as_authorized", { ...sent, seq: typeof sent.seq });
  const pending = (await db.call("find_clip_entries", { p_clip_id: clip.id })) as {
    entries: { seq: number }[];
  };
  record("find_clip_entries", {
    ...pending,
    entries: pending.entries.map((e) => ({ ...e, seq: typeof e.seq })),
  });
  await step(
    "drop_clip_entries_as_authorized",
    db.call("drop_clip_entries_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_key_id: null,
      p_through: sent.seq,
      p_count: 1,
    }),
  );
  await step(
    "remove_clip_link_as_authorized",
    db.call("remove_clip_link_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_key_id: null,
      p_link_id: (linked as { link_id: string }).link_id,
    }),
  );
  await step("delete_expired_clip, live", db.call("delete_expired_clip", { p_clip_id: clip.id }));
  await step(
    "delete_clip_as_authorized",
    db.call("delete_clip_as_authorized", {
      p_clip_id: clip.id,
      p_burn_after_read: false,
      p_key_id: null,
      p_delete_after: at(0),
    }),
  );
  // These read or change what every clip shares, so a batch of none returns the same everywhere.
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
