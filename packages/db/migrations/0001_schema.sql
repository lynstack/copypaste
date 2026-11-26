-- migrate:up
-- CopyPaste schema.
--
-- The app's tables and functions live in a schema of their own, `copypaste` (`DB_SCHEMA` in
-- `@copypaste/db`), apart from a host's in `public`. Every read and write goes through the API's
-- routes as the service role, the only role with usage of the schema, by calling its SQL
-- functions; RLS is on with no policies. File objects live in an S3-compatible store;
-- `storage_gc` is the queue of objects to delete, which the cleanup empties. A clip's text is a
-- Yjs doc: a stored state and the updates saved on top of it (`clip_updates`), which every reader
-- merges. Every change a load shows moves the clip's `version`, so a device holding one is told
-- nothing changed (`find_and_renew_clip`).
--
-- The limits restated here come from `@copypaste/core/limits`; the schema tests import
-- them, so a change fails until both agree.

-- The live-sync role's grant (0008) needs Postgres 16's `with inherit`: refuse an older one here,
-- before anything is made, rather than fail halfway.
do $$
begin
  if current_setting('server_version_num')::int < 160000 then
    raise exception 'CopyPaste needs Postgres 16 or later; this database runs %',
      current_setting('server_version');
  end if;
end
$$;

create schema copypaste;
grant usage on schema copypaste to service_role;

-- The service role gets every table and sequence made here, now or by a later migration. Every
-- role may execute a new function by a default a schema can't lift, so each migration revokes
-- its functions from them and grants them to the service role (without usage of the schema, no
-- other role could reach one anyway).
alter default privileges in schema copypaste grant all on tables to service_role;
alter default privileges in schema copypaste grant all on sequences to service_role;

-- ---------- tables ----------

create table copypaste.clips (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
  content text not null default '',
  encrypted boolean not null default false,
  -- The salt of the key the clip is encrypted under; null exactly when the clip is plain.
  salt text,
  -- A known text sealed under the clip's key, which a device opens to tell a passphrase is right
  -- before revealing a burn-after-read clip, which reading deletes. Set with the salt whenever
  -- the key is; null for a plain clip, or one whose creator sent none.
  key_check text,
  -- How the clip's key is made: from a passphrase (PBKDF2) or from a secret the clip's link
  -- carries (HKDF, no count); null exactly when the clip is plain.
  key_kind text
    constraint clips_key_kind_check check (key_kind in ('passphrase', 'link')),
  -- The PBKDF2 iteration count of a passphrase's key, KDF_ITERATIONS; null for any other clip.
  kdf_iterations int
    constraint clips_kdf_iterations_check check (kdf_iterations = 600000),
  burn_after_read boolean not null default false,
  owner_token_hash text not null,
  version integer not null default 1
    constraint clips_version_check check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- When the clip expires; slides with each use while kept_while_used.
  expires_at timestamptz not null,
  -- Kept while in use: expires_at slides to kept_days past each open or write.
  kept_while_used boolean not null default false,
  -- The days a clip kept while in use lasts past each use, as the site set them when it began to
  -- be kept so (`keep_while_used`); null while it isn't. SITE_LIMIT_BOUNDS.keptWhileUsedDays.
  kept_days int
    constraint clips_kept_days_check check (kept_days between 1 and 365),
  -- The text as a Yjs doc in base64, encrypted with the clip's key when the clip is. Null until a
  -- client saves one; clients use it only while its text equals `content`.
  crdt_state text,
  -- The version up to which every update is folded into `crdt_state` and `content`: every write
  -- of the text moves it to its own version.
  snapshot_version integer not null default 0,
  -- What `crdt_state` holds, as a Yjs snapshot (its vector and deletes) in base64, encrypted like
  -- it, as the device that wrote the state sent it: a device refused for being behind the state
  -- learns from it whether it holds the state already. Null when none was sent with it.
  crdt_snapshot text,
  -- The save that wrote the current version (its id, made by the device); null after any other
  -- change. A save sent beside it from the same tab may go over the version before it.
  last_save_id uuid,
  -- How many changes of `burn_after_read`, and of `expires_at`, the API made, each request
  -- counting whether or not its value was new: a change of either setting is sent over its own
  -- version, so a refusal says that setting itself was changed since, never the text or the
  -- other setting.
  burn_version integer not null default 0
    constraint clips_burn_version_check check (burn_version >= 0),
  expiry_version integer not null default 0
    constraint clips_expiry_version_check check (expiry_version >= 0),
  constraint clips_salt_iff_encrypted check (encrypted = (salt is not null)),
  -- A reader tries a passphrase on it before a reveal deletes the clip, leaving nothing else.
  constraint clips_key_check_iff_encrypted check (encrypted = (key_check is not null)),
  constraint clips_key_kind_iff_encrypted check (encrypted = (key_kind is not null)),
  constraint clips_kdf_iterations_iff_passphrase
    check (coalesce(key_kind = 'passphrase', false) = (kdf_iterations is not null)),
  constraint clips_snapshot_version_check check (snapshot_version between 0 and version),
  constraint clips_kept_days_iff_kept check (kept_while_used = (kept_days is not null)),
  -- MAX_STORED_TEXT_BYTES: any site's largest text, encrypted, as base64. The API holds the text
  -- to its own site's limit.
  constraint clips_content_size check (octet_length(content) <= 873852),
  -- MAX_CRDT_STATE_BYTES encrypted, as base64.
  constraint clips_crdt_state_size check (octet_length(crdt_state) <= 2796240),
  -- MAX_SNAPSHOT_BYTES.
  constraint clips_crdt_snapshot_size check (octet_length(crdt_snapshot) <= 65536)
);

create index clips_expires_at_idx on copypaste.clips (expires_at);

create table copypaste.clip_files (
  id uuid primary key default gen_random_uuid(),
  clip_id uuid not null references copypaste.clips (id) on delete cascade,
  -- The key of a confirmed file's object, which removing it deletes: no other row may name it.
  -- While pending, the key its upload's and each confirmation's copy's are named after.
  storage_path text not null unique,
  -- For an encrypted clip, the ciphertext of {"name","mime"}.
  name text not null,
  mime text not null,
  size bigint not null,
  uploaded boolean not null default false,
  created_at timestamptz not null default now(),
  -- When a pending upload may no longer be confirmed: UPLOAD_CONFIRM_SECONDS after registering
  -- it. Its object's tombstone falls due UPLOAD_LANDS_WITHIN_SECONDS later.
  confirm_by timestamptz not null,
  -- When an uploaded file is deleted, whatever its clip's lifetime: the site's fileLifetimeDays
  -- after its upload was confirmed. Null while pending.
  expires_at timestamptz,
  constraint clip_files_expires_iff_uploaded check (uploaded = (expires_at is not null)),
  -- MAX_STORED_FILE_BYTES: any site's largest file, 4 GB, plus 28 bytes of IV and auth tag for an
  -- encrypted one. The API holds a file to its own site's limit.
  constraint clip_files_size check (size > 0 and size <= 4294967324),
  -- MAX_FILE_NAME_LENGTH and MAX_MIME_LENGTH. The API counts UTF-16 code units and this counts
  -- characters, so it never refuses what the API accepts.
  constraint clip_files_name_length check (char_length(name) between 1 and 2048),
  constraint clip_files_mime_length check (char_length(mime) <= 200)
);

create index clip_files_clip_id_idx on copypaste.clip_files (clip_id);
create index clip_files_pending_idx on copypaste.clip_files (confirm_by) where not uploaded;
create index clip_files_expires_idx on copypaste.clip_files (expires_at) where uploaded;

-- Objects queued for removal. Every object is queued before it can exist (an upload's tombstone
-- written when it is registered, a copy's before a confirmation makes it, lifted for the copy
-- confirmed), so an upload that is abandoned, or lands after its clip was deleted, is still
-- cleaned up.
create table copypaste.storage_gc (
  storage_path text primary key,
  delete_after timestamptz not null default now(),
  -- When a cleanup last claimed the object to delete it from storage; null if none has. The
  -- cleanup deletes objects outside any transaction, so a confirm that finds its tombstone
  -- claimed refuses the upload: its object is being deleted.
  claimed_at timestamptz,
  -- The most the object may hold, in bytes, which counts toward the site's file storage until it
  -- is deleted: an upload's or a copy's its declared size (an upload's even once confirmed, as
  -- its link may write it again until the tombstone falls due), a removed file's its size.
  size bigint not null default 0 check (size >= 0)
);

create index storage_gc_delete_after_idx on copypaste.storage_gc (delete_after);

-- Each a Yjs update (base64, encrypted with the clip's key when the clip is) saved on top of the
-- clip's stored state, until a write of the whole text folds them in.
create table copypaste.clip_updates (
  clip_id uuid not null references copypaste.clips (id) on delete cascade,
  -- The clip version the update moved the clip to.
  seq integer not null check (seq >= 1),
  crdt_update text not null,
  primary key (clip_id, seq),
  -- MAX_STORED_CRDT_STATE_BYTES: no update is larger than the state.
  constraint clip_updates_size check (octet_length(crdt_update) <= 2796240)
);

-- The requests that changed a clip, by the `Idempotency-Key` the device sent, so the API answers
-- one sent again after a lost answer instead of making it twice. Written in the transaction of
-- the change; no foreign key, as a delete or a burn outlives its clip.
create table copypaste.clip_requests (
  idempotency_key uuid primary key,
  clip_id uuid not null,
  -- The clip's version the request moved it to; null when it deleted the clip.
  version integer,
  -- What the API answers from beyond the clip as it is now: a reveal's clip as it burned, an
  -- upload's file id. Null for every other request.
  answer jsonb,
  -- A request sent again past this is handled as new; the cleanup deletes the record.
  expires_at timestamptz not null
);

create index clip_requests_expires_at_idx on copypaste.clip_requests (expires_at);

alter table copypaste.clips enable row level security;
alter table copypaste.clip_files enable row level security;
alter table copypaste.storage_gc enable row level security;
alter table copypaste.clip_updates enable row level security;
alter table copypaste.clip_requests enable row level security;

-- ---------- file storage ----------

-- A private bucket files can live in through Supabase's S3 endpoint (docs/file-storage.md),
-- holding any site's largest file encrypted (MAX_STORED_FILE_BYTES). A reset keeps Storage, so a
-- bucket kept from before takes the same settings.
insert into storage.buckets (id, name, public, file_size_limit)
values ('clip-files', 'clip-files', false, 4294967324)
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration (packages/db/AGENTS.md).
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
