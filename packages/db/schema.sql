--
-- PostgreSQL database dump
--

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: copypaste; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA copypaste;

--
-- Name: append_clip_update_as_authorized(uuid, boolean, text, integer, text, integer, integer, uuid, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_salt text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid DEFAULT NULL::uuid, p_beside uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

--
-- Name: begin_clip_file_copy_as_authorized(uuid, boolean, uuid, text, interval); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_copy_path text, p_copy_window interval) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  burn boolean;
  pending copypaste.clip_files;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return 'gone';
  end if;
  select burn_after_read into burn from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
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

--
-- Name: burn_clip(uuid, text, timestamp with time zone, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.burn_clip(p_clip_id uuid, p_expect_salt text, p_delete_after timestamp with time zone, p_idempotency_key uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

--
-- Name: claim_due_storage_objects(integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.claim_due_storage_objects(p_limit integer) RETURNS text[]
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  with due as (
    select storage_path from copypaste.storage_gc
    where delete_after <= now()
    order by delete_after
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update copypaste.storage_gc g set claimed_at = now()
    from due
    where g.storage_path = due.storage_path
    returning g.storage_path
  )
  select coalesce(array_agg(storage_path), '{}') from claimed
$$;

--
-- Name: clip_change_columns(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_change_columns() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select array[
    'content', 'crdt_state', 'crdt_snapshot', 'last_save_id', 'snapshot_version',
    'burn_after_read', 'burn_version', 'encrypted', 'salt', 'key_check', 'key_kind',
    'kdf_iterations', 'expires_at', 'expiry_version', 'kept_days'
  ]
$$;

--
-- Name: clip_file_is_live(boolean, timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_file_is_live(p_uploaded boolean, p_confirm_by timestamp with time zone, p_expires_at timestamp with time zone) RETURNS boolean
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select coalesce(
    case when p_uploaded then p_expires_at else p_confirm_by end > clock_timestamp(),
    false
  )
$$;

--
-- Name: clip_files_of(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_files_of(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(to_jsonb(f) order by f.created_at), '[]'::jsonb)
  from copypaste.clip_files f
  where f.clip_id = p_clip_id
    and (not f.uploaded or copypaste.clip_file_is_live(f.uploaded, f.confirm_by, f.expires_at))
$$;

--
-- Name: clip_is_live(timestamp with time zone); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_is_live(p_expires_at timestamp with time zone) RETURNS boolean
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select p_expires_at > clock_timestamp()
$$;

--
-- Name: clip_updates_of(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_updates_of(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select coalesce(
    jsonb_agg(jsonb_build_object('seq', u.seq, 'crdt_update', u.crdt_update) order by u.seq),
    '[]'::jsonb
  )
  from copypaste.clip_updates u where u.clip_id = p_clip_id
$$;

--
-- Name: clip_without_text(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_without_text(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select to_jsonb(r) from (
    select id, slug, encrypted, salt, key_check, key_kind, kdf_iterations, burn_after_read,
           owner_token_hash, version, snapshot_version, burn_version, expiry_version, created_at, updated_at,
           expires_at, kept_while_used, kept_days
    from copypaste.clips where id = p_clip_id
  ) r
$$;

--
-- Name: confirm_clip_file_as_authorized(uuid, boolean, uuid, text, bigint, integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  burn boolean;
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
  select burn_after_read into burn from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return jsonb_build_object('status', 'changed');
  end if;
  -- Locked, as the cleanup drops abandoned uploads without the clip's lock.
  select * into confirmed from copypaste.clip_files
    where id = p_file_id and clip_id = p_clip_id
    for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  -- Confirmed already, by this request sent before: answered again, the version left as it is.
  if confirmed.uploaded then
    select version into moved from copypaste.clips where id = p_clip_id;
    return jsonb_build_object('status', 'ok', 'file', to_jsonb(confirmed), 'version', moved);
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
  return jsonb_build_object('status', 'ok', 'file', to_jsonb(confirmed), 'version', moved);
end;
$$;

--
-- Name: count_due_storage_objects(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.count_due_storage_objects() RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select count(*)::int from copypaste.storage_gc where delete_after <= now()
$$;

--
-- Name: create_clip(text, text, text, text, uuid, boolean, text, text, text, integer, boolean, text, timestamp with time zone, uuid, integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_salt text, p_key_check text, p_key_kind text, p_kdf_iterations integer, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid DEFAULT NULL::uuid, p_kept_days integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

--
-- Name: database_size_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.database_size_bytes() RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select pg_database_size(current_database())
$$;

--
-- Name: delete_clip(uuid, timestamp with time zone); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.delete_clip(p_clip_id uuid, p_delete_after timestamp with time zone DEFAULT now()) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

--
-- Name: delete_clip_as_authorized(uuid, boolean, timestamp with time zone, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_delete_after timestamp with time zone, p_idempotency_key uuid DEFAULT NULL::uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

--
-- Name: delete_expired_clip(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.delete_expired_clip(p_clip_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

--
-- Name: drop_folded_updates(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.drop_folded_updates() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  delete from copypaste.clip_updates where clip_id = new.id and seq <= new.snapshot_version;
  return new;
end;
$$;

--
-- Name: file_storage_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.file_storage_bytes() RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select (select coalesce(sum(size), 0) from copypaste.clip_files where uploaded)
    + (select coalesce(sum(size), 0) from copypaste.storage_gc)
$$;

--
-- Name: find_and_renew_clip(text, timestamp with time zone, integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_and_renew_clip(p_slug text, p_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_version integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  -- Passing over a row a write holds: that write renews it.
  update copypaste.clips set expires_at = now() + make_interval(days => kept_days)
    where id = (
      select id from copypaste.clips
      where slug = p_slug and kept_while_used and expires_at > now()
        and expires_at < now() + copypaste.kept_while_used_renew_below(kept_days)
      for update skip locked
    );
  -- One statement, on one snapshot (its helpers are stable, so read on it too): a clip deleted
  -- or made again meanwhile is read whole or not at all, never half from each.
  return (
    select case
      when c.created_at = p_created_at and c.version = p_version
        then jsonb_build_object('held', true, 'clip', copypaste.clip_without_text(c.id))
      else jsonb_build_object('held', false, 'clip', to_jsonb(c) || jsonb_build_object(
        'clip_files', copypaste.clip_files_of(c.id),
        'clip_updates', copypaste.clip_updates_of(c.id)
      ))
    end
    from copypaste.clips c where c.slug = p_slug
  );
end;
$$;

--
-- Name: find_applied_request(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_applied_request(p_key uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select jsonb_build_object('clip_id', r.clip_id, 'version', r.version, 'answer', r.answer)
  from copypaste.clip_requests r
  where r.idempotency_key = p_key and r.expires_at > now()
$$;

--
-- Name: find_clip_catch_up(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_clip_catch_up(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select copypaste.clip_without_text(c.id) || jsonb_build_object(
    'crdt_snapshot', c.crdt_snapshot,
    'clip_updates', copypaste.clip_updates_of(c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

--
-- Name: find_clip_without_text(text); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_clip_without_text(p_slug text) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select copypaste.clip_without_text(c.id) || jsonb_build_object(
    'last_save_id', c.last_save_id,
    'has_crdt_state', c.crdt_state is not null,
    'clip_files', copypaste.clip_files_of(c.id)
  )
  from copypaste.clips c where c.slug = p_slug
$$;

--
-- Name: forget_last_save(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.forget_last_save() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.last_save_id is not distinct from old.last_save_id then
    new.last_save_id := null;
  end if;
  return new;
end;
$$;

--
-- Name: forget_storage_objects(text[]); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.forget_storage_objects(p_paths text[]) RETURNS integer
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  with forgotten as (
    delete from copypaste.storage_gc where storage_path in (
      select storage_path from copypaste.storage_gc
      where storage_path = any (p_paths)
      for update skip locked
    )
    returning 1
  )
  select count(*)::int from forgotten
$$;

--
-- Name: is_copy_path_of(text, text); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.is_copy_path_of(p_copy_path text, p_storage_path text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select starts_with(p_copy_path, p_storage_path || '.')
    and substr(p_copy_path, length(p_storage_path) + 2)
      ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$_$;

--
-- Name: keep_while_used(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.keep_while_used() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.expires_at is null then
    if new.kept_days is null then
      raise exception 'A clip kept while in use needs its kept_days' using errcode = '23502';
    end if;
    new.kept_while_used := true;
    new.expires_at := now() + make_interval(days => new.kept_days);
  elsif tg_op = 'UPDATE' and new.version <> old.version then
    if new.expires_at is distinct from old.expires_at then
      new.kept_while_used := false;
      new.kept_days := null;
    elsif new.kept_while_used then
      new.expires_at := now() + make_interval(days => new.kept_days);
    end if;
  end if;
  return new;
end;
$$;

--
-- Name: kept_while_used_renew_below(integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.kept_while_used_renew_below(p_kept_days integer) RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select make_interval(days => p_kept_days)
    - least(interval '1 day', make_interval(days => p_kept_days) / 2)
$$;

--
-- Name: lock_live_clip(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.lock_live_clip(p_clip_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  until timestamptz;
begin
  select expires_at into until from copypaste.clips where id = p_clip_id for update;
  return found and copypaste.clip_is_live(until);
end;
$$;

--
-- Name: postpone_storage_objects(text[], integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.postpone_storage_objects(p_paths text[], p_delay_seconds integer) RETURNS integer
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  with postponed as (
    update copypaste.storage_gc
      set delete_after = greatest(delete_after, now() + make_interval(secs => p_delay_seconds))
    where storage_path in (
      select storage_path from copypaste.storage_gc
      where storage_path = any (p_paths)
      for update skip locked
    )
    returning 1
  )
  select count(*)::int from postponed
$$;

--
-- Name: queue_removed_file_object(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.queue_removed_file_object() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  insert into copypaste.storage_gc (storage_path, delete_after, size)
    values (old.storage_path, now(), old.size)
  on conflict (storage_path) do update
    set delete_after = greatest(copypaste.storage_gc.delete_after, excluded.delete_after),
      size = greatest(copypaste.storage_gc.size, excluded.size);
  return old;
end;
$$;

--
-- Name: reclaim_expired(integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.reclaim_expired(p_limit integer DEFAULT 5000) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  expired record;
  deleted int := 0;
begin
  for expired in
    select id from copypaste.clips
    where expires_at <= now()
    order by expires_at
    limit p_limit
    for update skip locked
  loop
    if copypaste.delete_clip(expired.id) then
      deleted := deleted + 1;
    end if;
  end loop;

  -- The first two conditions reach the partial indexes; the shared rule decides.
  delete from copypaste.clip_files f
    where ((not f.uploaded and f.confirm_by <= now()) or (f.uploaded and f.expires_at <= now()))
      and not copypaste.clip_file_is_live(f.uploaded, f.confirm_by, f.expires_at);
  delete from copypaste.clip_requests where expires_at <= now();
  return deleted;
end;
$$;

--
-- Name: record_clip_request(uuid, uuid, integer, jsonb, timestamp with time zone); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.record_clip_request(p_key uuid, p_clip_id uuid, p_version integer, p_answer jsonb DEFAULT NULL::jsonb, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if p_key is null then
    return;
  end if;
  insert into copypaste.clip_requests (idempotency_key, clip_id, version, answer, expires_at)
    values (
      p_key, p_clip_id, p_version, p_answer,
      least(coalesce(p_expires_at, 'infinity'), now() + interval '24 hours')
    )
  on conflict (idempotency_key) do update
    set clip_id = excluded.clip_id, version = excluded.version, answer = excluded.answer,
        expires_at = excluded.expires_at;
end;
$$;

--
-- Name: refuse_encryption_change_with_files(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.refuse_encryption_change_with_files() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

--
-- Name: register_clip_file_as_authorized(uuid, boolean, uuid, text, text, text, text, bigint, integer, interval, timestamp with time zone, interval, text, bigint, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_salt text, p_max_stored_bytes bigint, p_idempotency_key uuid DEFAULT NULL::uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  burn boolean;
  clip_salt text;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return 'gone';
  end if;
  select burn_after_read, salt into burn, clip_salt from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return 'changed';
  end if;
  if exists (
    select 1 from copypaste.clip_requests r
    join copypaste.clip_files f on f.id = (r.answer ->> 'file_id')::uuid
    where r.idempotency_key = p_idempotency_key and r.expires_at > now()
      and f.clip_id = p_clip_id and not f.uploaded
      and f.created_at > now() - p_link_window
  ) then
    return 'replayed';
  end if;
  if clip_salt is distinct from p_salt then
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
      (id, clip_id, storage_path, name, mime, size, uploaded, confirm_by)
    values (p_file_id, p_clip_id, p_storage_path, p_name, p_mime, p_size, false, p_confirm_by);
  perform copypaste.record_clip_request(
    p_idempotency_key, p_clip_id, null, jsonb_build_object('file_id', p_file_id)
  );
  return 'ok';
end;
$$;

--
-- Name: remove_clip_file_as_authorized(uuid, boolean, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  burn boolean;
  shown boolean;
  moved int;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read into burn from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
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
  return jsonb_build_object('status', 'ok', 'version', moved);
end;
$$;

--
-- Name: remove_pending_clip_file_as_authorized(uuid, boolean, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  burn boolean;
  stored boolean;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return 'gone';
  end if;
  select burn_after_read into burn from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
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

--
-- Name: update_clip_at_version(uuid, integer, jsonb, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: clip_files; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    clip_id uuid NOT NULL,
    storage_path text NOT NULL,
    name text NOT NULL,
    mime text NOT NULL,
    size bigint NOT NULL,
    uploaded boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    confirm_by timestamp with time zone NOT NULL,
    expires_at timestamp with time zone,
    CONSTRAINT clip_files_expires_iff_uploaded CHECK ((uploaded = (expires_at IS NOT NULL))),
    CONSTRAINT clip_files_mime_length CHECK ((char_length(mime) <= 200)),
    CONSTRAINT clip_files_name_length CHECK (((char_length(name) >= 1) AND (char_length(name) <= 2048))),
    CONSTRAINT clip_files_size CHECK (((size > 0) AND (size <= '4294967324'::bigint)))
);

--
-- Name: clip_requests; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_requests (
    idempotency_key uuid NOT NULL,
    clip_id uuid NOT NULL,
    version integer,
    answer jsonb,
    expires_at timestamp with time zone NOT NULL
);

--
-- Name: clip_updates; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_updates (
    clip_id uuid NOT NULL,
    seq integer NOT NULL,
    crdt_update text NOT NULL,
    CONSTRAINT clip_updates_seq_check CHECK ((seq >= 1)),
    CONSTRAINT clip_updates_size CHECK ((octet_length(crdt_update) <= 2796240))
);

--
-- Name: clips; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clips (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    content text DEFAULT ''::text NOT NULL,
    encrypted boolean DEFAULT false NOT NULL,
    salt text,
    key_check text,
    key_kind text,
    kdf_iterations integer,
    burn_after_read boolean DEFAULT false NOT NULL,
    owner_token_hash text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    kept_while_used boolean DEFAULT false NOT NULL,
    kept_days integer,
    crdt_state text,
    snapshot_version integer DEFAULT 0 NOT NULL,
    crdt_snapshot text,
    last_save_id uuid,
    burn_version integer DEFAULT 0 NOT NULL,
    expiry_version integer DEFAULT 0 NOT NULL,
    CONSTRAINT clips_burn_version_check CHECK ((burn_version >= 0)),
    CONSTRAINT clips_content_size CHECK ((octet_length(content) <= 873852)),
    CONSTRAINT clips_crdt_snapshot_size CHECK ((octet_length(crdt_snapshot) <= 65536)),
    CONSTRAINT clips_crdt_state_size CHECK ((octet_length(crdt_state) <= 2796240)),
    CONSTRAINT clips_expiry_version_check CHECK ((expiry_version >= 0)),
    CONSTRAINT clips_kdf_iterations_check CHECK ((kdf_iterations = 600000)),
    CONSTRAINT clips_kdf_iterations_iff_passphrase CHECK ((COALESCE((key_kind = 'passphrase'::text), false) = (kdf_iterations IS NOT NULL))),
    CONSTRAINT clips_kept_days_check CHECK (((kept_days >= 1) AND (kept_days <= 365))),
    CONSTRAINT clips_kept_days_iff_kept CHECK ((kept_while_used = (kept_days IS NOT NULL))),
    CONSTRAINT clips_key_check_iff_encrypted CHECK ((encrypted = (key_check IS NOT NULL))),
    CONSTRAINT clips_key_kind_check CHECK ((key_kind = ANY (ARRAY['passphrase'::text, 'link'::text]))),
    CONSTRAINT clips_key_kind_iff_encrypted CHECK ((encrypted = (key_kind IS NOT NULL))),
    CONSTRAINT clips_salt_iff_encrypted CHECK ((encrypted = (salt IS NOT NULL))),
    CONSTRAINT clips_slug_check CHECK ((slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'::text)),
    CONSTRAINT clips_snapshot_version_check CHECK (((snapshot_version >= 0) AND (snapshot_version <= version))),
    CONSTRAINT clips_version_check CHECK ((version >= 1))
);

--
-- Name: storage_gc; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.storage_gc (
    storage_path text NOT NULL,
    delete_after timestamp with time zone DEFAULT now() NOT NULL,
    claimed_at timestamp with time zone,
    size bigint DEFAULT 0 NOT NULL,
    CONSTRAINT storage_gc_size_check CHECK ((size >= 0))
);

--
-- Name: clip_files clip_files_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_files
    ADD CONSTRAINT clip_files_pkey PRIMARY KEY (id);

--
-- Name: clip_files clip_files_storage_path_key; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_files
    ADD CONSTRAINT clip_files_storage_path_key UNIQUE (storage_path);

--
-- Name: clip_requests clip_requests_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_requests
    ADD CONSTRAINT clip_requests_pkey PRIMARY KEY (idempotency_key);

--
-- Name: clip_updates clip_updates_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_updates
    ADD CONSTRAINT clip_updates_pkey PRIMARY KEY (clip_id, seq);

--
-- Name: clips clips_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clips
    ADD CONSTRAINT clips_pkey PRIMARY KEY (id);

--
-- Name: clips clips_slug_key; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clips
    ADD CONSTRAINT clips_slug_key UNIQUE (slug);

--
-- Name: storage_gc storage_gc_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.storage_gc
    ADD CONSTRAINT storage_gc_pkey PRIMARY KEY (storage_path);

--
-- Name: clip_files_clip_id_idx; Type: INDEX; Schema: copypaste; Owner: -
--

CREATE INDEX clip_files_clip_id_idx ON copypaste.clip_files USING btree (clip_id);

--
-- Name: clip_files_expires_idx; Type: INDEX; Schema: copypaste; Owner: -
--

CREATE INDEX clip_files_expires_idx ON copypaste.clip_files USING btree (expires_at) WHERE uploaded;

--
-- Name: clip_files_pending_idx; Type: INDEX; Schema: copypaste; Owner: -
--

CREATE INDEX clip_files_pending_idx ON copypaste.clip_files USING btree (confirm_by) WHERE (NOT uploaded);

--
-- Name: clip_requests_expires_at_idx; Type: INDEX; Schema: copypaste; Owner: -
--

CREATE INDEX clip_requests_expires_at_idx ON copypaste.clip_requests USING btree (expires_at);

--
-- Name: clips_expires_at_idx; Type: INDEX; Schema: copypaste; Owner: -
--

CREATE INDEX clips_expires_at_idx ON copypaste.clips USING btree (expires_at);

--
-- Name: storage_gc_delete_after_idx; Type: INDEX; Schema: copypaste; Owner: -
--

CREATE INDEX storage_gc_delete_after_idx ON copypaste.storage_gc USING btree (delete_after);

--
-- Name: clip_files clip_files_queue_removed_object; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clip_files_queue_removed_object AFTER DELETE ON copypaste.clip_files FOR EACH ROW WHEN (old.uploaded) EXECUTE FUNCTION copypaste.queue_removed_file_object();

--
-- Name: clips clips_drop_folded_updates; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_drop_folded_updates AFTER UPDATE OF snapshot_version ON copypaste.clips FOR EACH ROW WHEN ((new.snapshot_version > old.snapshot_version)) EXECUTE FUNCTION copypaste.drop_folded_updates();

--
-- Name: clips clips_encryption_changes_without_files; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_encryption_changes_without_files BEFORE UPDATE OF encrypted, salt, key_kind, kdf_iterations ON copypaste.clips FOR EACH ROW WHEN (((old.encrypted IS DISTINCT FROM new.encrypted) OR (old.salt IS DISTINCT FROM new.salt) OR (old.key_kind IS DISTINCT FROM new.key_kind) OR (old.kdf_iterations IS DISTINCT FROM new.kdf_iterations))) EXECUTE FUNCTION copypaste.refuse_encryption_change_with_files();

--
-- Name: clips clips_forget_last_save; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_forget_last_save BEFORE UPDATE OF version ON copypaste.clips FOR EACH ROW WHEN ((new.version IS DISTINCT FROM old.version)) EXECUTE FUNCTION copypaste.forget_last_save();

--
-- Name: clips clips_keep_while_used; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_keep_while_used BEFORE INSERT OR UPDATE ON copypaste.clips FOR EACH ROW EXECUTE FUNCTION copypaste.keep_while_used();

--
-- Name: clip_files clip_files_clip_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_files
    ADD CONSTRAINT clip_files_clip_id_fkey FOREIGN KEY (clip_id) REFERENCES copypaste.clips(id) ON DELETE CASCADE;

--
-- Name: clip_updates clip_updates_clip_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_updates
    ADD CONSTRAINT clip_updates_clip_id_fkey FOREIGN KEY (clip_id) REFERENCES copypaste.clips(id) ON DELETE CASCADE;

--
-- Name: clip_files; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_files ENABLE ROW LEVEL SECURITY;

--
-- Name: clip_requests; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: clip_updates; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_updates ENABLE ROW LEVEL SECURITY;

--
-- Name: clips; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clips ENABLE ROW LEVEL SECURITY;

--
-- Name: storage_gc; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.storage_gc ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA copypaste; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA copypaste TO service_role;

--
-- Name: FUNCTION append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_salt text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid, p_beside uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_salt text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid, p_beside uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_salt text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid, p_beside uuid) TO service_role;

--
-- Name: FUNCTION begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_copy_path text, p_copy_window interval); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_copy_path text, p_copy_window interval) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_copy_path text, p_copy_window interval) TO service_role;

--
-- Name: FUNCTION burn_clip(p_clip_id uuid, p_expect_salt text, p_delete_after timestamp with time zone, p_idempotency_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.burn_clip(p_clip_id uuid, p_expect_salt text, p_delete_after timestamp with time zone, p_idempotency_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.burn_clip(p_clip_id uuid, p_expect_salt text, p_delete_after timestamp with time zone, p_idempotency_key uuid) TO service_role;

--
-- Name: FUNCTION claim_due_storage_objects(p_limit integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.claim_due_storage_objects(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.claim_due_storage_objects(p_limit integer) TO service_role;

--
-- Name: FUNCTION clip_change_columns(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_change_columns() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_change_columns() TO service_role;

--
-- Name: FUNCTION clip_file_is_live(p_uploaded boolean, p_confirm_by timestamp with time zone, p_expires_at timestamp with time zone); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_file_is_live(p_uploaded boolean, p_confirm_by timestamp with time zone, p_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_file_is_live(p_uploaded boolean, p_confirm_by timestamp with time zone, p_expires_at timestamp with time zone) TO service_role;

--
-- Name: FUNCTION clip_files_of(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_files_of(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_files_of(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION clip_is_live(p_expires_at timestamp with time zone); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_is_live(p_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_is_live(p_expires_at timestamp with time zone) TO service_role;

--
-- Name: FUNCTION clip_updates_of(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_updates_of(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_updates_of(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION clip_without_text(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_without_text(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_without_text(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer) TO service_role;

--
-- Name: FUNCTION count_due_storage_objects(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.count_due_storage_objects() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.count_due_storage_objects() TO service_role;

--
-- Name: FUNCTION create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_salt text, p_key_check text, p_key_kind text, p_kdf_iterations integer, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid, p_kept_days integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_salt text, p_key_check text, p_key_kind text, p_kdf_iterations integer, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid, p_kept_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_salt text, p_key_check text, p_key_kind text, p_kdf_iterations integer, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid, p_kept_days integer) TO service_role;

--
-- Name: FUNCTION database_size_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.database_size_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.database_size_bytes() TO service_role;

--
-- Name: FUNCTION delete_clip(p_clip_id uuid, p_delete_after timestamp with time zone); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.delete_clip(p_clip_id uuid, p_delete_after timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.delete_clip(p_clip_id uuid, p_delete_after timestamp with time zone) TO service_role;

--
-- Name: FUNCTION delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_delete_after timestamp with time zone, p_idempotency_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_delete_after timestamp with time zone, p_idempotency_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_delete_after timestamp with time zone, p_idempotency_key uuid) TO service_role;

--
-- Name: FUNCTION delete_expired_clip(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.delete_expired_clip(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.delete_expired_clip(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION drop_folded_updates(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.drop_folded_updates() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.drop_folded_updates() TO service_role;

--
-- Name: FUNCTION file_storage_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.file_storage_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.file_storage_bytes() TO service_role;

--
-- Name: FUNCTION find_and_renew_clip(p_slug text, p_created_at timestamp with time zone, p_version integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_and_renew_clip(p_slug text, p_created_at timestamp with time zone, p_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_and_renew_clip(p_slug text, p_created_at timestamp with time zone, p_version integer) TO service_role;

--
-- Name: FUNCTION find_applied_request(p_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_applied_request(p_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_applied_request(p_key uuid) TO service_role;

--
-- Name: FUNCTION find_clip_catch_up(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_clip_catch_up(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_clip_catch_up(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION find_clip_without_text(p_slug text); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_clip_without_text(p_slug text) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_clip_without_text(p_slug text) TO service_role;

--
-- Name: FUNCTION forget_last_save(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.forget_last_save() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.forget_last_save() TO service_role;

--
-- Name: FUNCTION forget_storage_objects(p_paths text[]); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.forget_storage_objects(p_paths text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.forget_storage_objects(p_paths text[]) TO service_role;

--
-- Name: FUNCTION is_copy_path_of(p_copy_path text, p_storage_path text); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.is_copy_path_of(p_copy_path text, p_storage_path text) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.is_copy_path_of(p_copy_path text, p_storage_path text) TO service_role;

--
-- Name: FUNCTION keep_while_used(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.keep_while_used() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.keep_while_used() TO service_role;

--
-- Name: FUNCTION kept_while_used_renew_below(p_kept_days integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.kept_while_used_renew_below(p_kept_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.kept_while_used_renew_below(p_kept_days integer) TO service_role;

--
-- Name: FUNCTION lock_live_clip(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.lock_live_clip(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.lock_live_clip(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION postpone_storage_objects(p_paths text[], p_delay_seconds integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.postpone_storage_objects(p_paths text[], p_delay_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.postpone_storage_objects(p_paths text[], p_delay_seconds integer) TO service_role;

--
-- Name: FUNCTION queue_removed_file_object(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.queue_removed_file_object() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.queue_removed_file_object() TO service_role;

--
-- Name: FUNCTION reclaim_expired(p_limit integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.reclaim_expired(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.reclaim_expired(p_limit integer) TO service_role;

--
-- Name: FUNCTION record_clip_request(p_key uuid, p_clip_id uuid, p_version integer, p_answer jsonb, p_expires_at timestamp with time zone); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.record_clip_request(p_key uuid, p_clip_id uuid, p_version integer, p_answer jsonb, p_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.record_clip_request(p_key uuid, p_clip_id uuid, p_version integer, p_answer jsonb, p_expires_at timestamp with time zone) TO service_role;

--
-- Name: FUNCTION refuse_encryption_change_with_files(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.refuse_encryption_change_with_files() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.refuse_encryption_change_with_files() TO service_role;

--
-- Name: FUNCTION register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_salt text, p_max_stored_bytes bigint, p_idempotency_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_salt text, p_max_stored_bytes bigint, p_idempotency_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_salt text, p_max_stored_bytes bigint, p_idempotency_key uuid) TO service_role;

--
-- Name: FUNCTION remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid) TO service_role;

--
-- Name: FUNCTION remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid) TO service_role;

--
-- Name: FUNCTION update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid) TO service_role;

--
-- Name: TABLE clip_files; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clip_files TO service_role;

--
-- Name: TABLE clip_requests; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clip_requests TO service_role;

--
-- Name: TABLE clip_updates; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clip_updates TO service_role;

--
-- Name: TABLE clips; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clips TO service_role;

--
-- Name: TABLE storage_gc; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.storage_gc TO service_role;

--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: copypaste; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA copypaste GRANT ALL ON SEQUENCES TO service_role;

--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: copypaste; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA copypaste GRANT ALL ON TABLES TO service_role;

--
-- PostgreSQL database dump complete
--

