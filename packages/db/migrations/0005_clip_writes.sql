-- migrate:up
-- Making, changing and deleting a clip. Each write is conditional on what the API checked it
-- against (the version, the burn setting, the key), under the clip's row lock, and keeps the
-- request's Idempotency-Key in the same transaction (record_clip_request); the version and
-- `updated_at` move on the database's clock.

-- ---------- making and changing ----------

-- Whether a clip expiring at `p_expires_at` is still live, on the clock as it reads when asked,
-- not at the transaction's start.
create function copypaste.clip_is_live(p_expires_at timestamptz)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select p_expires_at > clock_timestamp()
$$;

-- Locks the clip `p_clip_id`, then answers whether it is live (clip_is_live) with the lock held,
-- so a write that waited on another past the expiry is refused, whatever the other did to the
-- row; false when it is gone too. Every write to a clip that exists takes it first, treating an
-- expired clip as gone, as every read does; only a deletion may still take one.
create function copypaste.lock_live_clip(p_clip_id uuid)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  until timestamptz;
begin
  select expires_at into until from copypaste.clips where id = p_clip_id for update;
  return found and copypaste.clip_is_live(until);
end;
$$;

-- Makes the clip `p_slug`, keeping the request `p_idempotency_key` (null: none named) with it.
-- `p_key_check` and `p_key_kind` are set with the salt, null for a plain clip; `p_kdf_iterations`
-- is the count of a passphrase's key, null for any other. Returns the clip as made (its row, no
-- files nor updates yet), or null when the name holds a clip already.
create function copypaste.create_clip(
  p_slug text,
  p_content text,
  p_crdt_state text,
  p_crdt_snapshot text,
  p_last_save_id uuid,
  p_encrypted boolean,
  p_salt text,
  p_key_check text,
  p_key_kind text,
  p_kdf_iterations int,
  p_burn_after_read boolean,
  p_owner_token_hash text,
  p_expires_at timestamptz,
  p_idempotency_key uuid default null,
  p_kept_days int default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  made copypaste.clips;
begin
  insert into copypaste.clips (
    slug, content, crdt_state, crdt_snapshot, last_save_id, encrypted, salt, key_check,
    key_kind, kdf_iterations, burn_after_read, owner_token_hash, expires_at, kept_days
  ) values (
    p_slug, p_content, p_crdt_state, p_crdt_snapshot, p_last_save_id, p_encrypted, p_salt,
    p_key_check, p_key_kind, p_kdf_iterations, p_burn_after_read, p_owner_token_hash,
    p_expires_at, p_kept_days
  )
  on conflict (slug) do nothing
  returning * into made;
  if not found then
    return null;
  end if;
  perform copypaste.record_clip_request(p_idempotency_key, made.id, made.version);
  return to_jsonb(made);
end;
$$;

-- What update_clip_at_version may change: every other column is the database's to move.
create function copypaste.clip_change_columns()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'content', 'crdt_state', 'crdt_snapshot', 'last_save_id', 'snapshot_version',
    'burn_after_read', 'burn_version', 'encrypted', 'salt', 'key_check', 'key_kind',
    'kdf_iterations', 'expires_at', 'expiry_version', 'kept_days'
  ]
$$;

-- Applies `p_change` (columns of clip_change_columns by name; any other is refused, SQLSTATE
-- 22023) to the clip only if it is still at `p_version`, moving it to the next version, and keeps
-- the request `p_idempotency_key` (null: none named) with it. A column left out keeps its value,
-- read neither from TOAST nor written again. The triggers may refuse it (PT409, the hint naming
-- the refusal). Returns the clip as changed, without its text (clip_without_text), or null when
-- it is gone, expired (lock_live_clip) or at another version.
create function copypaste.update_clip_at_version(
  p_clip_id uuid,
  p_version int,
  p_change jsonb,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  unknown text;
  moved int;
begin
  select k into unknown from jsonb_object_keys(p_change) k
    where k <> all (copypaste.clip_change_columns()) limit 1;
  if found then
    raise exception 'update_clip_at_version can''t change %', unknown using errcode = '22023';
  end if;
  if not copypaste.lock_live_clip(p_clip_id) then
    return null;
  end if;

  update copypaste.clips c set
    content = case when p_change ? 'content' then p_change ->> 'content' else c.content end,
    crdt_state = case when p_change ? 'crdt_state'
      then p_change ->> 'crdt_state' else c.crdt_state end,
    crdt_snapshot = case when p_change ? 'crdt_snapshot'
      then p_change ->> 'crdt_snapshot' else c.crdt_snapshot end,
    last_save_id = case when p_change ? 'last_save_id'
      then (p_change ->> 'last_save_id')::uuid else c.last_save_id end,
    snapshot_version = case when p_change ? 'snapshot_version'
      then (p_change ->> 'snapshot_version')::int else c.snapshot_version end,
    burn_after_read = case when p_change ? 'burn_after_read'
      then (p_change ->> 'burn_after_read')::boolean else c.burn_after_read end,
    burn_version = case when p_change ? 'burn_version'
      then (p_change ->> 'burn_version')::int else c.burn_version end,
    encrypted = case when p_change ? 'encrypted'
      then (p_change ->> 'encrypted')::boolean else c.encrypted end,
    salt = case when p_change ? 'salt' then p_change ->> 'salt' else c.salt end,
    key_check = case when p_change ? 'key_check' then p_change ->> 'key_check' else c.key_check end,
    key_kind = case when p_change ? 'key_kind' then p_change ->> 'key_kind' else c.key_kind end,
    kdf_iterations = case when p_change ? 'kdf_iterations'
      then (p_change ->> 'kdf_iterations')::int else c.kdf_iterations end,
    expires_at = case when p_change ? 'expires_at'
      then (p_change ->> 'expires_at')::timestamptz else c.expires_at end,
    expiry_version = case when p_change ? 'expiry_version'
      then (p_change ->> 'expiry_version')::int else c.expiry_version end,
    kept_days = case when p_change ? 'kept_days'
      then (p_change ->> 'kept_days')::int else c.kept_days end,
    version = c.version + 1,
    updated_at = now()
  where c.id = p_clip_id and c.version = p_version
  returning c.version into moved;
  if not found then
    return null;
  end if;
  perform copypaste.record_clip_request(p_idempotency_key, p_clip_id, moved);
  return copypaste.clip_without_text(p_clip_id);
end;
$$;

-- Appends `p_update`, the save `p_save_id`, to the clip's text, if the clip is still as the API
-- authorized the save against it (`p_burn_after_read`) and under the key the update was sealed
-- with (`p_salt`, null for a plain clip). `p_after` is the version whose text the device held;
-- the answer brings the updates saved since. Nothing is stored over a version older than the
-- last write of the whole state (a fold, which may have deleted words the update still holds) or
-- newer than the clip's: that is refused as 'behind', with find_clip_catch_up, for the device to
-- catch up from and send again. `p_beside`, the save of this tab's that was in flight when this
-- one was taken over the same version, counts as merged when it alone wrote since and stored a
-- state (one without regrew the text from its own seed, which no update fits): the rule whole
-- saves follow in the API (`isBasedOn`; both tested on `@copypaste/protocol`'s
-- beside-save-cases.ts). Refused as 'full' past `p_max_updates` updates or `p_max_bytes`
-- together. Never reads the text.
-- Returns {"status": "ok", "clip": <clip_without_text with `clip_files`>,
-- "missed": [{"seq", "crdt_update"}], "log": {"updates", "bytes"}},
-- {"status": "behind", "clip": <find_clip_catch_up>}, or
-- {"status": "gone" (no clip, or expired: lock_live_clip) | "changed" | "encryption" | "full"}.
create function copypaste.append_clip_update_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_salt text,
  p_after int,
  p_update text,
  p_max_updates int,
  p_max_bytes int,
  p_save_id uuid default null,
  p_beside uuid default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  burn boolean;
  clip_salt text;
  last_save uuid;
  has_state boolean;
  at_version int;
  folded_at int;
  after int := p_after;
  log_updates int;
  log_bytes bigint;
  missed jsonb;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, salt, last_save_id, crdt_state is not null, version, snapshot_version
    into burn, clip_salt, last_save, has_state, at_version, folded_at
    from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return jsonb_build_object('status', 'changed');
  end if;
  if clip_salt is distinct from p_salt then
    return jsonb_build_object('status', 'encryption');
  end if;
  if p_beside is not null and last_save = p_beside and at_version = p_after + 1 and has_state then
    after := at_version;
  end if;
  if after < folded_at or after > at_version then
    return jsonb_build_object('status', 'behind', 'clip', copypaste.find_clip_catch_up(p_clip_id));
  end if;

  select count(*), coalesce(sum(octet_length(crdt_update)), 0) into log_updates, log_bytes
    from copypaste.clip_updates where clip_id = p_clip_id;
  if log_updates + 1 > p_max_updates or log_bytes + octet_length(p_update) > p_max_bytes then
    return jsonb_build_object('status', 'full');
  end if;

  update copypaste.clips set version = version + 1, updated_at = now(), last_save_id = p_save_id
    where id = p_clip_id
    returning version into at_version;
  insert into copypaste.clip_updates (clip_id, seq, crdt_update)
    values (p_clip_id, at_version, p_update);

  select coalesce(
      jsonb_agg(jsonb_build_object('seq', seq, 'crdt_update', crdt_update) order by seq),
      '[]'::jsonb
    )
    into missed
    from copypaste.clip_updates
    where clip_id = p_clip_id and seq > after and seq < at_version;
  return jsonb_build_object(
    'status', 'ok',
    -- Its files as of the version it answers with: the append isn't conditional on one.
    'clip', copypaste.clip_without_text(p_clip_id) || jsonb_build_object(
      'clip_files', copypaste.clip_files_of(p_clip_id)
    ),
    'missed', missed,
    'log', jsonb_build_object(
      'updates', log_updates + 1,
      'bytes', log_bytes + octet_length(p_update)
    )
  );
end;
$$;

-- ---------- deleting ----------

-- Deletes a clip and its file rows, the trigger queuing each confirmed row's object at once, and
-- keeps the objects of the rows it deleted queued until `p_delete_after` if that is later: a
-- burn's files can still be fetched until then. Returns false if the clip was already gone, so
-- concurrent callers can tell which one deleted it. File rows are taken before their queued
-- objects, as the cleanup's sweep of abandoned uploads takes them.
create function copypaste.delete_clip(
  p_clip_id uuid,
  p_delete_after timestamptz default now()
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  paths text[];
begin
  perform 1 from copypaste.clips where id = p_clip_id for update;
  if not found then
    return false;
  end if;
  -- The rows it deletes itself: one the sweep took meanwhile keeps the sweep's own deadline.
  with gone as (
    delete from copypaste.clip_files where clip_id = p_clip_id returning storage_path
  )
  select array_agg(storage_path) into paths from gone;
  delete from copypaste.clips where id = p_clip_id;
  update copypaste.storage_gc set delete_after = greatest(delete_after, p_delete_after)
    where storage_path = any (paths);
  return true;
end;
$$;

-- Deletes a clip only if it has expired, checked under the row lock, so a clip extended after the
-- caller saw it expired is kept. Returns whether it deleted it.
create function copypaste.delete_expired_clip(p_clip_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from copypaste.clips
    where id = p_clip_id and expires_at <= now()
    for update;
  if not found then
    return false;
  end if;
  return copypaste.delete_clip(p_clip_id);
end;
$$;

-- Deletes the clip, keeping the request `p_idempotency_key`. Returns 'ok', 'gone' (expired too:
-- the cleanup deletes that) or 'changed'.
create function copypaste.delete_clip_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_delete_after timestamptz,
  p_idempotency_key uuid default null
) returns text
language plpgsql
set search_path = ''
as $$
declare
  burn boolean;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return 'gone';
  end if;
  select burn_after_read into burn from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return 'changed';
  end if;
  perform copypaste.delete_clip(p_clip_id, p_delete_after);
  perform copypaste.record_clip_request(p_idempotency_key, p_clip_id, null);
  return 'ok';
end;
$$;

-- Deletes a burn-after-read clip for the one reader who opens it, and returns the clip as it was
-- deleted, read under the row lock, so a save that landed after the reader's earlier read is what
-- they get: its row but its creator's token, its last save and its snapshot, with a
-- `clip_files` array and a `clip_updates` one (clip_updates_of), and once burned, when its files
-- go (`files_deleted_after`). Returns null if the clip was already gone; refuses one expired as
-- 'notFound' (PT409). Queues the file objects like delete_clip, and keeps that answer for
-- `p_idempotency_key` until `p_delete_after`. If burn-after-read was turned off meanwhile, the
-- clip is returned and kept; the caller tells by its `burn_after_read`. The burn is conditional
-- on the key the reader checked its passphrase against (`p_expect_salt`, null for a plain clip):
-- once the clip's key changed since, it is refused as 'encryption' (PT409), deleting nothing.
create function copypaste.burn_clip(
  p_clip_id uuid,
  p_expect_salt text,
  p_delete_after timestamptz,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  clip copypaste.clips;
  burned jsonb;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    -- Expired, not opened by another reader: the reader is told the clip is gone.
    if exists (select from copypaste.clips where id = p_clip_id) then
      raise exception 'The clip expired' using errcode = 'PT409', hint = 'notFound';
    end if;
    return null;
  end if;
  select * into clip from copypaste.clips where id = p_clip_id;
  burned := to_jsonb(clip) - 'owner_token_hash' - 'last_save_id' - 'crdt_snapshot'
    || jsonb_build_object(
      'clip_files', copypaste.clip_files_of(p_clip_id),
      'clip_updates', copypaste.clip_updates_of(p_clip_id)
    );
  if not clip.burn_after_read then
    return burned;
  end if;
  if clip.salt is distinct from p_expect_salt then
    raise exception 'The clip''s key changed since the reader checked its passphrase'
      using errcode = 'PT409', hint = 'encryption';
  end if;
  -- Kept with the answer, so a reader's request sent again gets links that end with the files.
  burned := burned || jsonb_build_object('files_deleted_after', p_delete_after);
  perform copypaste.delete_clip(p_clip_id, p_delete_after);
  -- Its reader's request sent again is answered with the clip, while its files can be fetched.
  perform copypaste.record_clip_request(p_idempotency_key, p_clip_id, null, burned, p_delete_after);
  return burned;
end;
$$;

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.clip_is_live(timestamptz),
  copypaste.lock_live_clip(uuid),
  copypaste.create_clip(
    text, text, text, text, uuid, boolean, text, text, text, int, boolean, text, timestamptz, uuid,
    int
  ),
  copypaste.clip_change_columns(),
  copypaste.update_clip_at_version(uuid, int, jsonb, uuid),
  copypaste.append_clip_update_as_authorized(uuid, boolean, text, int, text, int, int, uuid, uuid),
  copypaste.delete_clip(uuid, timestamptz),
  copypaste.delete_expired_clip(uuid),
  copypaste.delete_clip_as_authorized(uuid, boolean, timestamptz, uuid),
  copypaste.burn_clip(uuid, text, timestamptz, uuid)
from public, anon, authenticated;

grant execute on function
  copypaste.clip_is_live(timestamptz),
  copypaste.lock_live_clip(uuid),
  copypaste.create_clip(
    text, text, text, text, uuid, boolean, text, text, text, int, boolean, text, timestamptz, uuid,
    int
  ),
  copypaste.clip_change_columns(),
  copypaste.update_clip_at_version(uuid, int, jsonb, uuid),
  copypaste.append_clip_update_as_authorized(uuid, boolean, text, int, text, int, int, uuid, uuid),
  copypaste.delete_clip(uuid, timestamptz),
  copypaste.delete_expired_clip(uuid),
  copypaste.delete_clip_as_authorized(uuid, boolean, timestamptz, uuid),
  copypaste.burn_clip(uuid, text, timestamptz, uuid)
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration (packages/db/AGENTS.md).
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
