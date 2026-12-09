-- migrate:up
-- A clip's files. Each upload is registered with the deadline it may be confirmed by
-- (`confirm_by`; its object's tombstone falls due once an upload begun by then can no longer
-- complete) and, once confirmed, given the time it is deleted (`expires_at`); one rule,
-- clip_file_is_live, says from them whether a file still counts: for the file limit, the
-- confirm, a load, the cleanup and the encryption trigger alike.

-- A clip's files are encrypted with its current key or not at all, so turning encryption on or
-- off is refused while the clip has live files, pending uploads that may still be confirmed
-- included: one confirmed after the change would be in the wrong format.
-- register_clip_file_as_authorized checks the same under the clip's row lock, so neither can slip
-- past the other. A new key for another is let through: each file's key is wrapped again with it,
-- which the files' foreign key holds the transaction to (`clip_files_clip_id_key_id_fkey`).
-- SQLSTATE PT409 makes PostgREST respond with 409; the hint names the API's refusal code.
create function copypaste.refuse_encryption_change_with_files()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
begin
  if exists (
    select 1 from copypaste.clip_files f
    where f.clip_id = new.id
      and copypaste.clip_file_is_live(f.uploaded, f.confirm_by, f.expires_at)
  ) then
    raise exception 'Remove attached files before changing encryption'
      using errcode = 'PT409', hint = 'filesBlockEncryption';
  end if;
  return new;
end;
$$;

create trigger clips_encryption_changes_without_files
  before update of encrypted on copypaste.clips
  for each row
  when (old.encrypted is distinct from new.encrypted)
  execute function copypaste.refuse_encryption_change_with_files();

-- Queues the object of every confirmed file row deleted, however it goes (a clip deleted, burned
-- or expired, a file removed, a row deleted outright), at once, never bringing a later tombstone
-- forward. A pending row names no object yet: its upload's and each copy's own tombstones
-- delete those, each queued until it can no longer complete.
create function copypaste.queue_removed_file_object()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
begin
  insert into copypaste.storage_gc (storage_path, delete_after, size)
    values (old.storage_path, now(), old.size)
  on conflict (storage_path) do update
    set delete_after = greatest(copypaste.storage_gc.delete_after, excluded.delete_after),
      size = greatest(copypaste.storage_gc.size, excluded.size);
  return old;
end;
$$;

create trigger clip_files_queue_removed_object
  after delete on copypaste.clip_files
  for each row
  when (old.uploaded)
  execute function copypaste.queue_removed_file_object();

-- What the site's files take in the store, in bytes: every confirmed file whose row is left
-- (expired or not, its object not yet queued), and every object queued and not yet deleted, by
-- the most it may hold (`storage_gc.size`): an upload, pending or confirmed, until its tombstone
-- falls due; a confirmation's copy; a removed file waiting for the cleanup. A pending row counts
-- through its upload's tombstone alone.
create function copypaste.file_storage_bytes()
returns bigint
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select (select coalesce(sum(size), 0) from copypaste.clip_files where uploaded)
    + (select coalesce(sum(size), 0) from copypaste.storage_gc)
$$;

-- Registers an upload, to be confirmed by `p_confirm_by`, if the clip is still as the API
-- authorized it (`p_burn_after_read`), has room for it (`p_max_files` live files), the site has
-- room for it (`file_storage_bytes`, and this one, within `p_max_stored_bytes`), `p_key_id` is
-- the clip's key id (null for an unencrypted clip) and `p_wrapped_key` is the file's key wrapped
-- under it for an encrypted clip, null for an unencrypted one; queues the object its upload link
-- writes (`p_upload_path`, which a confirmation copies from) for deletion `p_upload_window` past
-- `p_confirm_by` (the longest an upload begun with the link may take to complete,
-- `UPLOAD_LANDS_WITHIN_SECONDS` in @copypaste/core), whatever happens, and keeps the request
-- `p_idempotency_key` with the file's id. Returns 'ok', 'gone' (no clip, or expired:
-- lock_live_clip), 'changed', 'encryption', 'full', or
-- 'replayed' when that request registered a file of this clip still pending, less than
-- `p_link_window` ago (the route's `replayUpload` responds to it until its link runs out), or
-- 'storageFull' when the site has no room. All under the clip's lock, so concurrent requests
-- can't all pass the count, nor two copies of one request both register a file; the site's room
-- under a lock every registration takes, so registrations to two clips can't both pass it.
create function copypaste.register_clip_file_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_file_id uuid,
  p_storage_path text,
  p_upload_path text,
  p_name text,
  p_mime text,
  p_size bigint,
  p_max_files int,
  p_link_window interval,
  p_confirm_by timestamptz,
  p_upload_window interval,
  p_key_id text,
  p_wrapped_key text,
  p_max_stored_bytes bigint,
  p_idempotency_key uuid default null
) returns text
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  burn boolean;
  clip_key_id text;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return 'gone';
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return 'changed';
  end if;
  if exists (
    select 1 from copypaste.clip_requests r
    join copypaste.clip_files f on f.id = (r.answer ->> 'file_id')::uuid
    where r.idempotency_key = p_idempotency_key and r.expires_at > now()
      and r.kind = 'register_file' and f.clip_id = p_clip_id and not f.uploaded
      and f.created_at > now() - p_link_window
  ) then
    return 'replayed';
  end if;
  if clip_key_id is distinct from p_key_id or (clip_key_id is null) <> (p_wrapped_key is null) then
    return 'encryption';
  end if;
  if (
    select count(*) from copypaste.clip_files f
    where f.clip_id = p_clip_id
      and copypaste.clip_file_is_live(f.uploaded, f.confirm_by, f.expires_at)
  ) >= p_max_files then
    return 'full';
  end if;
  -- Taken after the clip's lock, as nothing takes them the other way round; held to commit.
  perform pg_advisory_xact_lock(hashtext('copypaste.file_storage'));
  if copypaste.file_storage_bytes() + p_size > p_max_stored_bytes then
    return 'storageFull';
  end if;

  insert into copypaste.storage_gc (storage_path, delete_after, size)
    values (p_upload_path, p_confirm_by + p_upload_window, p_size)
  on conflict (storage_path) do update
    set delete_after = excluded.delete_after, size = excluded.size;
  insert into copypaste.clip_files
      (id, clip_id, storage_path, name, mime, size, uploaded, confirm_by, key_id, wrapped_key)
    values (
      p_file_id, p_clip_id, p_storage_path, p_name, p_mime, p_size, false, p_confirm_by,
      clip_key_id, p_wrapped_key
    );
  perform copypaste.record_clip_request(
    p_idempotency_key, p_clip_id, 'register_file', null,
    jsonb_build_object('file_id', p_file_id)
  );
  return 'ok';
end;
$$;

-- Whether `p_copy_path` is a key a confirmation may copy the upload of the file registered at
-- `p_storage_path` to: that key, a dot, and the attempt's UUID (`copyPathOf` in @copypaste/core),
-- never the upload's own (`.upload`) nor another file's, which a cleanup would then delete.
create function copypaste.is_copy_path_of(p_copy_path text, p_storage_path text)
returns boolean
language sql
immutable
set search_path = ''
set timezone = 'UTC'
as $$
  select starts_with(p_copy_path, p_storage_path || '.')
    and substr(p_copy_path, length(p_storage_path) + 2)
      ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

-- The writes below, made on a file as authorized, return 'changed' when the clip's burn-after-read
-- or its key (`p_key_id`, the key id it was authorized under, null for an unencrypted clip) is no
-- longer so: who may make them depends on both, the key through its write proof.

-- Queues `p_copy_path`, where a confirmation is about to copy one of the clip's uploads, for
-- deletion at the upload's deadline or `p_copy_window` from now, whichever is later (the longest
-- a copy may take to complete, `COPY_LANDS_WITHIN_SECONDS` in @copypaste/core), so a copy no
-- confirmation records still goes, even one completing past the deadline; the one confirmed is
-- lifted then. Returns 'ok', 'gone' (the file, or the clip, expired too), 'changed',
-- 'confirmed' (no copy is needed: the file is stored already) or 'expired' (past its deadline);
-- raises 22023 for a key that isn't one of the file's copies (is_copy_path_of). Locks the clip,
-- then the file row, as confirm_clip_file_as_authorized does.
create function copypaste.begin_clip_file_copy_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_file_id uuid,
  p_copy_path text,
  p_copy_window interval
) returns text
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  burn boolean;
  clip_key_id text;
  pending copypaste.clip_files;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return 'gone';
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return 'changed';
  end if;
  select * into pending from copypaste.clip_files
    where id = p_file_id and clip_id = p_clip_id
    for update;
  if not found then
    return 'gone';
  end if;
  if pending.uploaded then
    return 'confirmed';
  end if;
  if not copypaste.is_copy_path_of(p_copy_path, pending.storage_path) then
    raise exception 'Not a key for a copy of this file' using errcode = '22023';
  end if;
  if not copypaste.clip_file_is_live(pending.uploaded, pending.confirm_by, pending.expires_at) then
    return 'expired';
  end if;
  insert into copypaste.storage_gc (storage_path, delete_after, size)
    values (p_copy_path, greatest(pending.confirm_by, now() + p_copy_window), pending.size)
  on conflict (storage_path) do update
    set delete_after = excluded.delete_after, size = excluded.size;
  return 'ok';
end;
$$;

-- Marks one of the clip's uploads as stored at `p_storage_path`, the copy this confirmation made
-- (begin_clip_file_copy_as_authorized), with the copy's size and its expiry `p_file_days` from
-- now, lifts that copy's tombstone, and moves the clip's version on. One stored already is
-- returned as it is, at the key the first confirmation recorded, so neither a retried confirm
-- nor one racing it changes the file: its caller deletes its own copy. An upload past its
-- deadline, or whose copy's tombstone a cleanup claimed or already forgot, is refused as
-- 'expired': that copy may be deleted; a key that isn't one of the file's copies raises 22023
-- (is_copy_path_of). Locks the clip, the file row, then the tombstone, the order a deletion and
-- the cleanup's sweep take them in.
-- Returns {"status": "ok", "file": <row>, "version": <the clip's>, "announce_on":
-- <channel_subject_of>}, or {"status": "gone" (the file, or the clip, expired too) | "changed" |
-- "expired"}.
create function copypaste.confirm_clip_file_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_file_id uuid,
  p_storage_path text,
  p_size bigint,
  p_file_days int
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  burn boolean;
  clip_key_id text;
  confirmed copypaste.clip_files;
  claimed timestamptz;
  moved int;
begin
  -- SITE_LIMIT_BOUNDS.fileLifetimeDays: the API holds a file to its own site's days.
  if p_file_days not between 1 and 365 then
    raise exception 'A file lasts 1 to 365 days' using errcode = '23514';
  end if;
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'changed');
  end if;
  -- Locked, as the cleanup drops abandoned uploads without the clip's lock.
  select * into confirmed from copypaste.clip_files
    where id = p_file_id and clip_id = p_clip_id
    for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  -- Confirmed already, by a retry of this confirm or one racing it: returned as stored, the
  -- clip's version unchanged.
  if confirmed.uploaded then
    select version into moved from copypaste.clips where id = p_clip_id;
    return jsonb_build_object(
      'status', 'ok', 'file', to_jsonb(confirmed), 'version', moved,
      'announce_on', copypaste.channel_subject_of(p_clip_id)
    );
  end if;
  if not copypaste.clip_file_is_live(
    confirmed.uploaded, confirmed.confirm_by, confirmed.expires_at
  ) then
    return jsonb_build_object('status', 'expired');
  end if;
  if not copypaste.is_copy_path_of(p_storage_path, confirmed.storage_path) then
    raise exception 'Not a key for a copy of this file' using errcode = '22023';
  end if;
  -- Locked by its path alone: a condition on claimed_at would pass over a claim not yet committed.
  -- Queued before the copy, a tombstone goes only once confirmed or claimed and forgotten.
  select claimed_at into claimed from copypaste.storage_gc
    where storage_path = p_storage_path
    for update;
  if not found or claimed is not null then
    return jsonb_build_object('status', 'expired');
  end if;

  update copypaste.clip_files
    set storage_path = p_storage_path, uploaded = true, size = p_size,
      expires_at = now() + make_interval(days => p_file_days)
    where id = p_file_id
    returning * into confirmed;
  delete from copypaste.storage_gc where storage_path = confirmed.storage_path;
  -- Its upload's tombstone stays, at the size declared, beside the file's own: the link may write
  -- the upload again after the route deletes it, until `p_upload_window` past its deadline.
  update copypaste.clips set version = version + 1, updated_at = now()
    where id = p_clip_id
    returning version into moved;
  return jsonb_build_object(
    'status', 'ok', 'file', to_jsonb(confirmed), 'version', moved,
    'announce_on', copypaste.channel_subject_of(p_clip_id)
  );
end;
$$;

-- Removes one of the clip's files, its object queued by the trigger; an uploaded one, which a
-- load shows, moves the clip's version on. Returns {"status": "ok", "version": <the clip's>,
-- "announce_on": <channel_subject_of>}, or {"status": "gone" | "changed"} ('gone': the file, or
-- the clip, expired too).
create function copypaste.remove_clip_file_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_file_id uuid
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  burn boolean;
  clip_key_id text;
  shown boolean;
  moved int;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'changed');
  end if;
  delete from copypaste.clip_files where id = p_file_id and clip_id = p_clip_id
    returning uploaded into shown;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  update copypaste.clips set version = version + case when shown then 1 else 0 end,
      updated_at = case when shown then now() else updated_at end
    where id = p_clip_id
    returning version into moved;
  return jsonb_build_object(
    'status', 'ok', 'version', moved, 'announce_on', copypaste.channel_subject_of(p_clip_id)
  );
end;
$$;

-- Removes one of the clip's files only while it is pending, as a confirmation refusing its
-- upload does, so a confirmation racing it that recorded the file keeps it. Its upload's and each
-- copy's own tombstones delete their objects; the version stays, as no load shows a pending file.
-- Returns 'ok', 'gone' (the file, or the clip, expired too), 'changed', or 'confirmed' (the file
-- is stored now, and kept).
create function copypaste.remove_pending_clip_file_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_file_id uuid
) returns text
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  burn boolean;
  clip_key_id text;
  stored boolean;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return 'gone';
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return 'changed';
  end if;
  -- Locked, as the cleanup drops abandoned uploads without the clip's lock.
  select uploaded into stored from copypaste.clip_files
    where id = p_file_id and clip_id = p_clip_id
    for update;
  if not found then
    return 'gone';
  end if;
  if stored then
    return 'confirmed';
  end if;
  delete from copypaste.clip_files where id = p_file_id;
  return 'ok';
end;
$$;

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.refuse_encryption_change_with_files(),
  copypaste.queue_removed_file_object(),
  copypaste.register_clip_file_as_authorized(
    uuid, boolean, uuid, text, text, text, text, bigint, int, interval, timestamptz, interval,
    text, text, bigint, uuid
  ),
  copypaste.is_copy_path_of(text, text),
  copypaste.file_storage_bytes(),
  copypaste.begin_clip_file_copy_as_authorized(uuid, boolean, text, uuid, text, interval),
  copypaste.confirm_clip_file_as_authorized(uuid, boolean, text, uuid, text, bigint, int),
  copypaste.remove_clip_file_as_authorized(uuid, boolean, text, uuid),
  copypaste.remove_pending_clip_file_as_authorized(uuid, boolean, text, uuid)
from public, anon, authenticated;

grant execute on function
  copypaste.refuse_encryption_change_with_files(),
  copypaste.queue_removed_file_object(),
  copypaste.register_clip_file_as_authorized(
    uuid, boolean, uuid, text, text, text, text, bigint, int, interval, timestamptz, interval,
    text, text, bigint, uuid
  ),
  copypaste.is_copy_path_of(text, text),
  copypaste.file_storage_bytes(),
  copypaste.begin_clip_file_copy_as_authorized(uuid, boolean, text, uuid, text, interval),
  copypaste.confirm_clip_file_as_authorized(uuid, boolean, text, uuid, text, bigint, int),
  copypaste.remove_clip_file_as_authorized(uuid, boolean, text, uuid),
  copypaste.remove_pending_clip_file_as_authorized(uuid, boolean, text, uuid)
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
