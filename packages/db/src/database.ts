import type { KeyKind } from "@copypaste/core/limits";
import type { Database as Generated, Json } from "./database.types.ts";

export type { Json };

/** The Postgres schema the app's tables and functions live in, apart from a host's. */
export const DB_SCHEMA = "copypaste";

type Functions = Generated[typeof DB_SCHEMA]["Functions"];

/** A row of the table `Name`, as generated. */
type Tables<Name extends keyof Generated[typeof DB_SCHEMA]["Tables"]> =
  Generated[typeof DB_SCHEMA]["Tables"][Name]["Row"];

/** A function's arguments with those named in `Nullable` that may be null. */
type WithNullable<Name extends keyof Functions, Nullable extends keyof Functions[Name]["Args"]> = {
  Args: Omit<Functions[Name]["Args"], Nullable> & {
    [K in Nullable]: Functions[Name]["Args"][K] | null;
  };
  Returns: Functions[Name]["Returns"];
};

/**
 * The writes made only while the clip is under the key it was authorized under: `p_key_id` is
 * null for an unencrypted clip.
 */
type KeyedWrite =
  | "add_clip_link_as_authorized"
  | "delete_clip_as_authorized"
  | "begin_clip_file_copy_as_authorized"
  | "confirm_clip_file_as_authorized"
  | "remove_clip_file_as_authorized"
  | "remove_pending_clip_file_as_authorized"
  | "remove_clip_link_as_authorized";

/**
 * The schema as generated from the migrations (`pnpm db:types`), with what Postgres can't
 * declare: a function argument that may be null.
 */
export type Database = {
  [DB_SCHEMA]: Omit<Generated[typeof DB_SCHEMA], "Functions"> & {
    Functions: Omit<
      Functions,
      | "register_clip_file_as_authorized"
      | "append_clip_update_as_authorized"
      | "create_clip"
      | "burn_on_reveal"
      | "rekey_clip_as_authorized"
      | "send_clip_entry_as_authorized"
      | "drop_clip_entries_as_authorized"
      | KeyedWrite
    > & {
      [Name in KeyedWrite]: WithNullable<Name, "p_key_id">;
    } & {
      /** `p_key_id` is null for an unencrypted clip's file, and `p_wrapped_key` too. */
      register_clip_file_as_authorized: WithNullable<
        "register_clip_file_as_authorized",
        "p_key_id" | "p_wrapped_key"
      >;
      /** `p_key_id` is null for an unencrypted clip. */
      append_clip_update_as_authorized: WithNullable<
        "append_clip_update_as_authorized",
        "p_key_id"
      >;
      /** `p_expect_key_id` is null for an unencrypted clip. */
      burn_on_reveal: WithNullable<"burn_on_reveal", "p_expect_key_id">;
      /**
       * `p_expect_key_id` is null for an unencrypted clip; the new key's arguments, to turn it off.
       */
      rekey_clip_as_authorized: WithNullable<
        "rekey_clip_as_authorized",
        "p_expect_key_id" | "p_new_key_id" | "p_write_proof_hash" | "p_key_slots" | "p_file_keys"
      >;
      /** `p_key_id` is null for an entry sent as written, to an unencrypted clip. */
      send_clip_entry_as_authorized: WithNullable<"send_clip_entry_as_authorized", "p_key_id">;
      /** `p_key_id` is null for an unencrypted clip. */
      drop_clip_entries_as_authorized: WithNullable<"drop_clip_entries_as_authorized", "p_key_id">;
      /** As the `clips` columns of the same names may be; `p_expires_at` null keeps it in use. */
      create_clip: WithNullable<
        "create_clip",
        | "p_crdt_state"
        | "p_crdt_snapshot"
        | "p_last_save_id"
        | "p_key_id"
        | "p_write_proof_hash"
        | "p_key_slots"
        | "p_expires_at"
      >;
    };
  };
};

/**
 * A `copypaste.clips` row. `content` is ciphertext when `encrypted`; `expires_at` slides past each
 * open or write while `kept_while_used`.
 */
export type ClipRow = Tables<"clips">;

/** A `copypaste.clip_files` row. `uploaded` stays false until the upload is confirmed. */
export type ClipFileRow = Tables<"clip_files">;

/**
 * One of the slots an encrypted clip opens through, as `clip_key_slots_of` reads it:
 * without its clip's id. `kind` is one of `KEY_KINDS`, as its check allows.
 */
export type ClipKeySlotRow = Omit<Tables<"clip_key_slots">, "clip_id" | "kind"> & {
  kind: KeyKind;
};

/** An update a clip's text holds past its stored state: `crdt_update` sealed like the text. */
export type ClipUpdateRow = Pick<Tables<"clip_updates">, "seq" | "crdt_update">;
