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
      | "burn_clip"
    > & {
      /** `p_salt` is null for a plain clip's file. */
      register_clip_file_as_authorized: WithNullable<"register_clip_file_as_authorized", "p_salt">;
      /** `p_salt` is null for a plain clip. */
      append_clip_update_as_authorized: WithNullable<"append_clip_update_as_authorized", "p_salt">;
      /** `p_expect_salt` is null for a plain clip. */
      burn_clip: WithNullable<"burn_clip", "p_expect_salt">;
      /** As the `clips` columns of the same names may be; `p_expires_at` null keeps it in use. */
      create_clip: WithNullable<
        "create_clip",
        | "p_crdt_state"
        | "p_crdt_snapshot"
        | "p_last_save_id"
        | "p_salt"
        | "p_key_check"
        | "p_key_kind"
        | "p_kdf_iterations"
        | "p_expires_at"
      >;
    };
  };
};

/**
 * A `copypaste.clips` row. `content` is ciphertext when `encrypted`; `expires_at` slides past each
 * open or write while `kept_while_used`. `key_kind` is one of `KEY_KINDS`, as its check allows.
 */
export type ClipRow = Omit<Tables<"clips">, "key_kind"> & { key_kind: KeyKind | null };

/** A `copypaste.clip_files` row. `uploaded` stays false until the upload is confirmed. */
export type ClipFileRow = Tables<"clip_files">;

/** An update a clip's text holds past its stored state: `crdt_update` sealed like the text. */
export type ClipUpdateRow = Pick<Tables<"clip_updates">, "seq" | "crdt_update">;
