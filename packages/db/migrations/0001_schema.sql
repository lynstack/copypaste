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
  -- Names the key the clip is encrypted under, a root secret in slots (`clip_key_slots`); null
  -- exactly when the clip is unencrypted.
  key_id text,
  -- SHA-256, in hex, of the write proof the clip's key makes, which a change to the clip proves
  -- its key with; null exactly when the clip is unencrypted.
  write_proof_hash text
    constraint clips_write_proof_hash_check check (write_proof_hash ~ '^[0-9a-f]{64}$'),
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
  -- An encrypted clip's entry key pair, made new with its key: what a write-only link's holder
  -- sends in (`clip_entries`) is sealed to the public key (a P-256 point, base64:
  -- ENTRY_PUBLIC_KEY_LENGTH), and opened with the private key, which the clip keeps wrapped by
  -- its content key (WRAPPED_KEY_LENGTH of base64). Null exactly when the clip is unencrypted.
  entry_public_key text
    constraint clips_entry_public_key_check
      check (entry_public_key ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(entry_public_key) = 88),
  entry_private_key text
    constraint clips_entry_private_key_check
      check (entry_private_key ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(entry_private_key) = 80),
  constraint clips_key_id_iff_encrypted check (encrypted = (key_id is not null)),
  constraint clips_write_proof_iff_encrypted check (encrypted = (write_proof_hash is not null)),
  constraint clips_entry_keys_together
    check ((entry_public_key is null) = (entry_private_key is null)),
  constraint clips_entry_key_iff_encrypted check (encrypted = (entry_public_key is not null)),
  constraint clips_snapshot_version_check check (snapshot_version between 0 and version),
  constraint clips_kept_days_iff_kept check (kept_while_used = (kept_days is not null)),
  -- MAX_STORED_TEXT_BYTES: any site's largest text, encrypted, as base64. The API holds the text
  -- to its own site's limit.
  constraint clips_content_size check (octet_length(content) <= 873852),
  -- MAX_CRDT_STATE_BYTES encrypted, as base64.
  constraint clips_crdt_state_size check (octet_length(crdt_state) <= 2796240),
  -- MAX_SNAPSHOT_BYTES.
  constraint clips_crdt_snapshot_size check (octet_length(crdt_snapshot) <= 65536),
  -- What a slot or a file's key names its clip's current key by: a new key strands each.
  constraint clips_id_key_id_key unique (id, key_id)
);

create index clips_expires_at_idx on copypaste.clips (expires_at);

create table copypaste.clip_files (
  id uuid primary key default gen_random_uuid(),
  clip_id uuid not null references copypaste.clips (id) on delete cascade,
  -- The order files were registered in, which created_at can't give: two may share an instant.
  seq bigint generated always as identity,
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
  -- For an encrypted clip, the clip key the file's own key is wrapped under, and that key
  -- (FILE_KEY_BYTES) wrapped by the content key, base64; null for an unencrypted clip's file.
  key_id text,
  wrapped_key text
    constraint clip_files_wrapped_key_check
      check (wrapped_key ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(wrapped_key) = 80),
  constraint clip_files_expires_iff_uploaded check (uploaded = (expires_at is not null)),
  constraint clip_files_wrapped_key_iff_key_id check ((key_id is null) = (wrapped_key is null)),
  -- A new key of the clip must wrap the file's key again in the same transaction, or not commit.
  constraint clip_files_clip_id_key_id_fkey foreign key (clip_id, key_id)
    references copypaste.clips (id, key_id) on delete cascade deferrable initially deferred,
  -- MAX_STORED_FILE_BYTES: any site's largest file, 4 GB, plus 28 bytes of IV and auth tag for
  -- each 64 KiB chunk of an encrypted one. The API holds a file to its own site's limit.
  constraint clip_files_size check (size > 0 and size <= 4296802304),
  -- MAX_FILE_NAME_LENGTH and MAX_MIME_LENGTH. The API counts UTF-16 code units and this counts
  -- characters, so it never refuses what the API accepts.
  constraint clip_files_name_length check (char_length(name) between 1 and 2048),
  constraint clip_files_mime_length check (char_length(mime) <= 200)
);

create index clip_files_clip_id_idx on copypaste.clip_files (clip_id);
create index clip_files_pending_idx on copypaste.clip_files (confirm_by) where not uploaded;
create index clip_files_expires_idx on copypaste.clip_files (expires_at) where uploaded;

-- The ways to open an encrypted clip: each wraps the clip's root secret, which
-- its key id names, under a key of the slot's own, made from a passphrase or a link's secret.
-- A clip holds at most one passphrase slot and MAX_LINK_SLOTS link slots (`insert_key_slots`).
create table copypaste.clip_key_slots (
  clip_id uuid not null,
  -- The clip key whose root secret the slot wraps: always the clip's current one.
  key_id text not null,
  -- Made by the device, as the slot's wrap is bound to it.
  slot_id uuid not null,
  -- The order slots were given in, which created_at can't give: one write gives several.
  seq bigint generated always as identity,
  kind text not null
    constraint clip_key_slots_kind_check check (kind in ('passphrase', 'link')),
  -- 16 random bytes, base64, the slot's key is derived with.
  salt text not null
    constraint clip_key_slots_salt_check check (salt ~ '^[A-Za-z0-9+/]{22}==$'),
  -- KDF_ITERATIONS for a passphrase slot; null for a link slot, whose key needs no stretching.
  kdf_iterations int
    constraint clip_key_slots_kdf_iterations_check check (kdf_iterations = 600000),
  -- The root secret (ROOT_SECRET_BYTES) wrapped by the slot's key, base64: WRAPPED_KEY_LENGTH.
  wrapped_root text not null
    constraint clip_key_slots_wrapped_root_check
      check (wrapped_root ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(wrapped_root) = 80),
  -- A link slot's secret sealed by the clip key's links' secrets key (`linkSecretsKey`), base64, so
  -- every device that holds the root secret can give the link again: SEALED_LINK_SECRET_LENGTH.
  -- Null for a passphrase slot.
  sealed_secret text
    constraint clip_key_slots_sealed_secret_check
      check (sealed_secret ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(sealed_secret) = 68),
  created_at timestamptz not null default now(),
  primary key (clip_id, slot_id),
  constraint clip_key_slots_kdf_iterations_iff_passphrase
    check ((kind = 'passphrase') = (kdf_iterations is not null)),
  constraint clip_key_slots_sealed_secret_iff_link
    check ((kind = 'link') = (sealed_secret is not null)),
  -- A new key of the clip must replace its slots in the same transaction, or not commit: no slot
  -- wrapping an old root secret is left beside the new one.
  constraint clip_key_slots_clip_id_key_id_fkey foreign key (clip_id, key_id)
    references copypaste.clips (id, key_id) on delete cascade deferrable initially deferred
);

create unique index clip_key_slots_one_passphrase_idx on copypaste.clip_key_slots (clip_id)
  where kind = 'passphrase';

-- The read-only and write-only links a clip's creator hands out. Each carries a secret in its
-- fragment, from which a device makes the token it sends in place of the clip's name
-- (`linkAuthToken`); the server finds the clip by the token's hash alone. A link belongs to one
-- clip, never to its name: it goes when its clip is deleted, burned or expires, when the clip turns
-- burn-after-read (one person reads such a clip once; a link is for many), and when the clip's key
-- changes, as the link's secret is sealed under that key.

create table copypaste.clip_links (
  -- Chosen by the device that gives the link, which binds its sealed secret to it, as a slot's.
  link_id uuid not null,
  clip_id uuid not null references copypaste.clips (id) on delete cascade,
  -- The order links were given in.
  seq bigint generated always as identity,
  kind text not null
    constraint clip_links_kind_check check (kind in ('read', 'write')),
  -- The SHA-256 of the link's token, hex: the only form of the token the server keeps.
  token_hash text not null
    constraint clip_links_token_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  -- The link's secret, so a device holding the clip's name can give the link again: as written
  -- (LINK_SECRET_PATTERN) on an unencrypted clip, which the server reads anyway; sealed by the
  -- links' secrets key of the clip key `key_id` (SEALED_LINK_SECRET_LENGTH, base64) on an
  -- encrypted one.
  secret text not null,
  -- The clip key the secret is sealed under: always the clip's current one; null while the clip
  -- is unencrypted.
  key_id text,
  -- A read-only link's read slot on an encrypted clip: the content key of the clip key `key_id`
  -- wrapped under a key the link's secret makes (`wrapContentKey`), WRAPPED_KEY_LENGTH of base64,
  -- which its holder reads the clip with. Null for any other link.
  read_slot text
    constraint clip_links_read_slot_check
      check (read_slot ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(read_slot) = 80),
  -- A write-only link's code of its clip's entry public key on an encrypted clip: HMAC-SHA-256
  -- under a key the link's secret makes (`entryKeyMac`), ENTRY_KEY_MAC_LENGTH of base64, which
  -- its holder checks the key it is handed against. Null for any other link.
  entry_key_mac text
    constraint clip_links_entry_key_mac_check
      check (entry_key_mac ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(entry_key_mac) = 44),
  created_at timestamptz not null default now(),
  primary key (clip_id, link_id),
  constraint clip_links_token_hash_key unique (token_hash),
  constraint clip_links_entry_key_mac_iff_encrypted_write
    check ((kind = 'write' and key_id is not null) = (entry_key_mac is not null)),
  constraint clip_links_read_slot_iff_encrypted_read
    check ((kind = 'read' and key_id is not null) = (read_slot is not null)),
  constraint clip_links_secret_check check (
    case when key_id is null
      then secret ~ '^[A-Za-z0-9_-]{22}$'
      else secret ~ '^[A-Za-z0-9+/]*={0,2}$' and char_length(secret) = 68
    end
  )
);


-- What write-only links' holders sent into a clip (its entries), kept until a device holding its
-- name merges them into its text, or drops them. Each is text as sent on an unencrypted clip; on
-- an encrypted one, sealed to the entry public key of the clip key `key_id` (`sealEntry`), so
-- neither the server nor its sender reads it. Sending one moves no version and renews nothing.
create table copypaste.clip_entries (
  clip_id uuid not null references copypaste.clips (id) on delete cascade,
  -- The order entries were sent in, which a merge names the entries it took by.
  seq bigint generated always as identity,
  -- The clip key whose entry public key the entry is sealed to; null for one sent as written.
  key_id text,
  entry text not null,
  primary key (clip_id, seq),
  -- MAX_STORED_ENTRY_BYTES: the largest entry, sealed, as base64.
  constraint clip_entries_size check (octet_length(entry) between 1 and 87508),
  -- A new key of the clip can't strand an entry sealed to the old one, which nothing would open:
  -- it commits only once the clip's entries are merged or dropped (rekey_clip_as_authorized).
  constraint clip_entries_clip_id_key_id_fkey foreign key (clip_id, key_id)
    references copypaste.clips (id, key_id) on delete cascade deferrable initially deferred
);

-- Objects queued for removal. Every object is queued before it can exist (an upload's tombstone
-- written when it is registered, a copy's before a confirmation makes it, lifted for the copy
-- confirmed), so an upload that is abandoned, or completes after its clip was deleted, is still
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

-- The requests that changed a clip, by the `Idempotency-Key` the device sent, so the API responds
-- to a retry after a lost response instead of making the change twice. Written in the transaction
-- of the change; no foreign key, as a delete or a burn outlives its clip.
create table copypaste.clip_requests (
  idempotency_key uuid primary key,
  clip_id uuid not null,
  -- Which write it was (`APPLIED_REQUEST_KINDS`, `@copypaste/db`'s clip-requests.ts): a retry is
  -- answered from a record of its own route's kind alone.
  kind text not null check (
    kind in (
      'create', 'save', 'change_expiry', 'rekey', 'add_key_slot', 'delete', 'reveal', 'add_link',
      'send_entry', 'register_file'
    )
  ),
  -- The clip's version once the request committed; null for a kind that records none (a delete,
  -- a reveal that burned the clip, a file registered), and for those alone
  -- (`APPLIED_REQUEST_KINDS`' `versioned`).
  version integer,
  constraint clip_requests_version_by_kind check (
    (version is null) = (kind in ('delete', 'reveal', 'register_file'))
  ),
  -- What the API's response needs beyond the clip as it is now: a reveal's clip as it burned, an
  -- upload's file id. Null for every other request.
  answer jsonb,
  -- A retry past this is handled as a new request; the cleanup deletes the record.
  expires_at timestamptz not null
);

create index clip_requests_expires_at_idx on copypaste.clip_requests (expires_at);

alter table copypaste.clips enable row level security;
alter table copypaste.clip_files enable row level security;
alter table copypaste.clip_key_slots enable row level security;
alter table copypaste.clip_links enable row level security;
alter table copypaste.clip_entries enable row level security;
alter table copypaste.storage_gc enable row level security;
alter table copypaste.clip_updates enable row level security;
alter table copypaste.clip_requests enable row level security;

-- ---------- file storage ----------

-- A private bucket files can live in through Supabase's S3 endpoint (docs/file-storage.md),
-- holding any site's largest file encrypted (MAX_STORED_FILE_BYTES). A reset keeps Storage, so a
-- bucket kept from before takes the same settings.
insert into storage.buckets (id, name, public, file_size_limit)
values ('clip-files', 'clip-files', false, 4296802304)
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
