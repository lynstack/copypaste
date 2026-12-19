import { DB_SCHEMA, type Database } from "./database.ts";

export { DB_SCHEMA };

type Functions = Database[typeof DB_SCHEMA]["Functions"];

/** `T`, keyed by exactly the functions in `DB_SCHEMA`, else a compile error. */
type EveryFunction<
  T extends Record<keyof Functions, boolean> & Record<Exclude<keyof T, keyof Functions>, never>,
> = T;

/**
 * Whether the server calls each SQL function in `DB_SCHEMA`; the others are the schema's own
 * helpers. Keyed by every function, so a new one fails to compile until it is placed here.
 */
type CalledByServer = EveryFunction<{
  add_clip_link_as_authorized: true;
  add_key_slot_as_authorized: true;
  address_budget_subject: false;
  append_clip_update_as_authorized: true;
  begin_clip_file_copy_as_authorized: true;
  burn_on_reveal: true;
  channel_subject_of: false;
  claim_due_storage_objects: true;
  clip_change_growth: false;
  clip_change_written: false;
  spend_read_budget: false;
  clip_change_columns: false;
  clip_file_is_live: false;
  clip_files_of: false;
  clip_without_text: false;
  clip_is_live: false;
  clip_key_slots_of: false;
  clip_links_of: false;
  clip_updates_of: false;
  clip_meta: false;
  confirm_clip_file_as_authorized: true;
  count_due_storage_objects: true;
  create_clip: true;
  database_size_bytes: true;
  delete_clip: false;
  delete_clip_as_authorized: true;
  delete_expired_clip: true;
  drop_clip_entries_as_authorized: true;
  file_storage_bytes: true;
  find_and_renew_clip: true;
  find_and_renew_clip_by_link: true;
  find_and_count_applied_request: true;
  find_clip_catch_up: true;
  find_clip_entries: true;
  find_clip_without_text: true;
  fold_stored_bytes: false;
  forget_storage_objects: true;
  insert_key_slots: false;
  is_copy_path_of: false;
  kept_while_used_is_due: false;
  kept_while_used_renew_below: false;
  lock_live_clip: false;
  postpone_storage_objects: true;
  reclaim_expired: true;
  renew_kept_while_used: false;
  record_clip_request: false;
  add_lacking_stored_bytes: false;
  correct_stored_bytes: false;
  register_clip_file_as_authorized: true;
  rekey_clip_as_authorized: true;
  send_clip_entry_as_authorized: true;
  site_reads_shard: false;
  spend_address_budget: false;
  take_clip_entries: false;
  remove_clip_file_as_authorized: true;
  remove_clip_link_as_authorized: true;
  remove_pending_clip_file_as_authorized: true;
  update_clip_at_version: true;
  whole_clip: false;
}>;

/** A SQL function in `DB_SCHEMA` the server calls: every read and write it makes is one. */
export type DbFunction = {
  [Fn in keyof Functions]: CalledByServer[Fn] extends true ? Fn : never;
}[keyof Functions];

/** The function's named arguments; one left out takes its default. */
type DbArgs<Fn extends DbFunction> = Functions[Fn]["Args"];

/** What the function returns, as JSON (`to_jsonb`); a `jsonb` one may be null. */
type DbResult<Fn extends DbFunction> = Functions[Fn]["Returns"];

/**
 * An error the database raised: its SQLSTATE `code` (`PT409` for a refusal, which `hint` names
 * by its code in `REFUSALS`), or one from the connection to it.
 */
export class DbError extends Error {
  override name = "DbError";
  readonly code: string;
  readonly hint: string | null;

  /** `hint` is kept only when it is text, as a refusal's code is; null otherwise. */
  constructor({ code, message, hint }: { code: string; message: string; hint?: unknown }) {
    super(message);
    this.code = code;
    this.hint = typeof hint === "string" && hint !== "" ? hint : null;
  }
}

/**
 * How the server reaches the database: by calling its SQL functions, the same on every driver
 * (`db.integration.ts` checks each).
 */
export type DbDriver = {
  /** Calls `fn` with `args` by name; rejects with a `DbError` when the database raises one. */
  call: <Fn extends DbFunction>(fn: Fn, args: DbArgs<Fn>) => Promise<DbResult<Fn>>;
};
