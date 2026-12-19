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
-- Name: add_clip_link_as_authorized(uuid, boolean, text, jsonb, integer, uuid, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.add_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link jsonb, p_max_links integer, p_replaces uuid DEFAULT NULL::uuid, p_idempotency_key uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
  kept int;
  made uuid;
  moved int;
  before jsonb;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn or burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'changed');
  end if;
  -- A copy of this request that waited for the lock while its first gave the link.
  select answer ->> 'link_id' into made from copypaste.clip_requests
    where idempotency_key = p_idempotency_key and clip_id = p_clip_id and expires_at > now()
      and kind = 'add_link';
  if found then
    return jsonb_build_object(
      'status', 'replayed', 'link_id', made, 'links', copypaste.clip_links_of(p_clip_id)
    );
  end if;
  -- The link's id, which the device chose, as another request gave a link of it.
  if exists (
    select from copypaste.clip_links
    where clip_id = p_clip_id and link_id = (p_link ->> 'link_id')::uuid
  ) then
    return jsonb_build_object('status', 'taken');
  end if;
  if p_replaces is not null and not exists (
    select from copypaste.clip_links
    where link_id = p_replaces and clip_id = p_clip_id and kind = p_link ->> 'kind'
  ) then
    return jsonb_build_object('status', 'missing');
  end if;
  select count(*) into kept from copypaste.clip_links
    where clip_id = p_clip_id and kind = p_link ->> 'kind';
  if p_replaces is null and kept >= least(p_max_links, 8) then
    return jsonb_build_object('status', 'full');
  end if;

  before := copypaste.channel_subject_of(p_clip_id);
  if p_replaces is null then
    insert into copypaste.clip_links (
      clip_id, link_id, kind, token_hash, secret, key_id, read_slot, entry_key_mac
    ) values (
      p_clip_id, (p_link ->> 'link_id')::uuid, p_link ->> 'kind', p_link ->> 'token_hash',
      p_link ->> 'secret', clip_key_id, p_link ->> 'read_slot', p_link ->> 'entry_key_mac'
    )
    returning link_id into made;
  else
    -- In the replaced link's row, which keeps its place in the order given.
    update copypaste.clip_links set
      link_id = (p_link ->> 'link_id')::uuid, token_hash = p_link ->> 'token_hash',
      secret = p_link ->> 'secret', key_id = clip_key_id, read_slot = p_link ->> 'read_slot',
      entry_key_mac = p_link ->> 'entry_key_mac', created_at = now()
    where clip_id = p_clip_id and link_id = p_replaces
    returning link_id into made;
  end if;
  update copypaste.clips set version = version + 1, updated_at = now()
    where id = p_clip_id
    returning version into moved;
  perform copypaste.record_clip_request(
    p_idempotency_key, p_clip_id, 'add_link', moved, jsonb_build_object('link_id', made)
  );
  return jsonb_build_object(
    'status', 'ok', 'link_id', made, 'links', copypaste.clip_links_of(p_clip_id),
    'announce_on', before
  );
end;
$$;

--
-- Name: add_key_slot_as_authorized(uuid, boolean, text, jsonb, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.add_key_slot_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_expect_key_id text, p_slot jsonb, p_idempotency_key uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
  moved int;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return jsonb_build_object('status', 'changed');
  end if;
  -- A copy of this request that waited for the lock while its first added the slot.
  if exists (
    select from copypaste.clip_requests
    where idempotency_key = p_idempotency_key and clip_id = p_clip_id and expires_at > now()
      and kind = 'add_key_slot'
  ) then
    return jsonb_build_object('status', 'replayed');
  end if;
  if clip_key_id is null or clip_key_id is distinct from p_expect_key_id then
    return jsonb_build_object('status', 'encryption');
  end if;
  if exists (
    select from copypaste.clip_key_slots
    where clip_id = p_clip_id and slot_id::text = p_slot ->> 'slot_id'
  ) then
    return jsonb_build_object('status', 'slotTaken');
  end if;
  if (
    select count(*) filter (where kind = 'passphrase') > 0 and p_slot ->> 'kind' = 'passphrase'
      or count(*) filter (where kind = 'link') >= 8 and p_slot ->> 'kind' = 'link'
    from copypaste.clip_key_slots where clip_id = p_clip_id
  ) then
    return jsonb_build_object('status', 'full');
  end if;

  perform copypaste.insert_key_slots(p_clip_id, clip_key_id, jsonb_build_array(p_slot));
  update copypaste.clips set version = version + 1, updated_at = now()
    where id = p_clip_id
    returning version into moved;
  perform copypaste.record_clip_request(p_idempotency_key, p_clip_id, 'add_key_slot', moved);
  return jsonb_build_object('status', 'ok', 'clip', copypaste.clip_meta(p_clip_id));
end;
$$;

--
-- Name: add_lacking_stored_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.add_lacking_stored_bytes() RETURNS bigint
    LANGUAGE sql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  with lacking as (
    select (select coalesce(sum(size), 0) from copypaste.clip_files where uploaded)
      + (select coalesce(sum(size), 0) from copypaste.storage_gc)
      - (select coalesce(sum(bytes), 0) from copypaste.stored_bytes) as bytes
  ),
  added as (
    insert into copypaste.stored_bytes (bytes) select bytes from lacking where bytes <> 0
  )
  select bytes from lacking
$$;

--
-- Name: address_budget_subject(text, date); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.address_budget_subject(p_address text, p_day date) RETURNS bytea
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select sha256(convert_to(
    to_char(p_day, 'YYYY-MM-DD') || ' ' || case
      when family(p_address::inet) = 6 then host(network(set_masklen(p_address::inet, 64)))
      else host(p_address::inet)
    end,
    'UTF8'
  ))
$$;

--
-- Name: append_clip_update_as_authorized(uuid, boolean, text, integer, text, integer, integer, uuid, uuid, bigint, integer, text, bigint, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid DEFAULT NULL::uuid, p_beside uuid DEFAULT NULL::uuid, p_entries_through bigint DEFAULT NULL::bigint, p_entries_count integer DEFAULT NULL::integer, p_address text DEFAULT NULL::text, p_address_bytes bigint DEFAULT NULL::bigint, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
  last_save uuid;
  has_state boolean;
  at_version int;
  folded_at int;
  after int := p_after;
  log_updates int;
  log_bytes bigint;
  missed jsonb;
  answer jsonb;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id, last_save_id, crdt_state is not null, version, snapshot_version
    into burn, clip_key_id, last_save, has_state, at_version, folded_at
    from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return jsonb_build_object('status', 'changed');
  end if;
  if clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'encryption');
  end if;
  if p_beside is not null and last_save = p_beside and at_version = p_after + 1 and has_state then
    after := at_version;
  end if;
  if after < folded_at or after > at_version then
    return jsonb_build_object('status', 'behind', 'clip', copypaste.find_clip_catch_up(p_clip_id, p_reads));
  end if;

  select count(*), coalesce(sum(octet_length(crdt_update)), 0) into log_updates, log_bytes
    from copypaste.clip_updates where clip_id = p_clip_id;
  if log_updates + 1 > p_max_updates or log_bytes + octet_length(p_update) > p_max_bytes then
    return jsonb_build_object('status', 'full');
  end if;
  if p_entries_through is not null
    and not copypaste.take_clip_entries(p_clip_id, p_entries_through, p_entries_count)
  then
    return jsonb_build_object('status', 'entriesChanged');
  end if;
  perform copypaste.spend_address_budget(
    p_address, 'clips', octet_length(p_update), p_address_bytes
  );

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
  answer := jsonb_build_object(
    'status', 'ok',
    -- Its files as of the version it returns: the append isn't conditional on one.
    'clip', copypaste.clip_meta(p_clip_id) || jsonb_build_object(
      'clip_files', copypaste.clip_files_of(p_clip_id)
    ),
    'missed', missed,
    'log', jsonb_build_object(
      'updates', log_updates + 1,
      'bytes', log_bytes + octet_length(p_update)
    )
  );
  perform copypaste.spend_read_budget(
    p_reads, answer, case when missed = '[]'::jsonb then 'row' else 'text' end
  );
  return answer;
end;
$$;

--
-- Name: begin_clip_file_copy_as_authorized(uuid, boolean, text, uuid, text, interval); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_copy_path text, p_copy_window interval) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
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

--
-- Name: burn_on_reveal(uuid, text, timestamp with time zone, uuid, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.burn_on_reveal(p_clip_id uuid, p_expect_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid DEFAULT NULL::uuid, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
  burned := to_jsonb(clip) - 'owner_token_hash' - 'write_proof_hash' - 'last_save_id'
    - 'crdt_snapshot' - 'entry_private_key'
    || jsonb_build_object(
      'clip_files', copypaste.clip_files_of(p_clip_id),
      'clip_key_slots', copypaste.clip_key_slots_of(p_clip_id),
      'clip_links', copypaste.clip_links_of(p_clip_id),
      'clip_updates', copypaste.clip_updates_of(p_clip_id),
      'pending_entries', (select count(*) from copypaste.clip_entries where clip_id = p_clip_id)
    );
  perform copypaste.spend_read_budget(p_reads, burned, 'text');
  if not clip.burn_after_read then
    return burned;
  end if;
  if clip.key_id is distinct from p_expect_key_id then
    raise exception 'The clip''s key changed since the reader checked its passphrase'
      using errcode = 'PT409', hint = 'encryption';
  end if;
  -- Kept with the result, so a retry of the reader's request gets links that end with the files.
  burned := burned || jsonb_build_object('files_deleted_after', p_delete_after);
  perform copypaste.delete_clip(p_clip_id, p_delete_after);
  -- A retry of its reader's request gets the clip back, while its files can be fetched.
  perform copypaste.record_clip_request(
    p_idempotency_key, p_clip_id, 'reveal', null, burned, p_delete_after
  );
  return burned;
end;
$$;

--
-- Name: channel_subject_of(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.channel_subject_of(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select jsonb_build_object(
    'id', c.id,
    'burn_after_read', c.burn_after_read,
    'encrypted', c.encrypted,
    'key_id', c.key_id,
    'clip_links', coalesce(
      (
        select jsonb_agg(jsonb_build_object('link_id', l.link_id, 'kind', l.kind) order by l.seq)
        from copypaste.clip_links l where l.clip_id = c.id
      ),
      '[]'::jsonb
    )
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

--
-- Name: claim_due_storage_objects(integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.claim_due_storage_objects(p_limit integer) RETURNS text[]
    LANGUAGE sql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
    AS $$
  select array[
    'content', 'crdt_state', 'crdt_snapshot', 'last_save_id', 'snapshot_version',
    'burn_after_read', 'burn_version', 'expires_at', 'expiry_version', 'kept_days'
  ]
$$;

--
-- Name: clip_change_growth(uuid, integer, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_change_growth(p_clip_id uuid, p_version integer, p_change jsonb) RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select
    case when p_change ? 'content'
      then coalesce(octet_length(p_change ->> 'content'), 0) - octet_length(c.content)
      else 0 end
    + case when p_change ? 'crdt_state'
      then coalesce(octet_length(p_change ->> 'crdt_state'), 0)
        - coalesce(octet_length(c.crdt_state), 0)
      else 0 end
    + case when p_change ? 'crdt_snapshot'
      then coalesce(octet_length(p_change ->> 'crdt_snapshot'), 0)
        - coalesce(octet_length(c.crdt_snapshot), 0)
      else 0 end
    - case when p_change ? 'snapshot_version'
      then (
        select coalesce(sum(octet_length(u.crdt_update)), 0)
        from copypaste.clip_updates u
        where u.clip_id = c.id and u.seq <= (p_change ->> 'snapshot_version')::int
      )
      else 0 end
  from copypaste.clips c
  where c.id = p_clip_id and c.version = p_version
$$;

--
-- Name: clip_change_written(jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_change_written(p_change jsonb) RETURNS bigint
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select coalesce(octet_length(p_change ->> 'content'), 0)::bigint
    + coalesce(octet_length(p_change ->> 'crdt_state'), 0)
    + coalesce(octet_length(p_change ->> 'crdt_snapshot'), 0)
$$;

--
-- Name: clip_file_is_live(boolean, timestamp with time zone, timestamp with time zone); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_file_is_live(p_uploaded boolean, p_confirm_by timestamp with time zone, p_expires_at timestamp with time zone) RETURNS boolean
    LANGUAGE sql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
    AS $$
  select coalesce(jsonb_agg(to_jsonb(f) order by f.seq), '[]'::jsonb)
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
    SET "TimeZone" TO 'UTC'
    AS $$
  select p_expires_at > clock_timestamp()
$$;

--
-- Name: clip_key_slots_of(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_key_slots_of(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select coalesce(
    jsonb_agg(to_jsonb(s) - 'clip_id' order by s.seq),
    '[]'::jsonb
  )
  from copypaste.clip_key_slots s where s.clip_id = p_clip_id
$$;

--
-- Name: clip_links_of(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_links_of(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object('link_id', link_id, 'kind', kind, 'secret', secret, 'key_id', key_id)
      order by seq
    ),
    '[]'::jsonb
  )
  from copypaste.clip_links where clip_id = p_clip_id;
$$;

--
-- Name: clip_meta(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_meta(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select to_jsonb(r) || jsonb_build_object(
    'clip_key_slots', copypaste.clip_key_slots_of(r.id),
    'clip_links', copypaste.clip_links_of(r.id),
    'pending_entries', (select count(*) from copypaste.clip_entries e where e.clip_id = r.id)
  )
  from (
    select id, slug, encrypted, key_id, write_proof_hash, burn_after_read, owner_token_hash,
           version, snapshot_version, burn_version, expiry_version, created_at, updated_at,
           expires_at, kept_while_used, kept_days, entry_public_key
    from copypaste.clips where id = p_clip_id
  ) r
$$;

--
-- Name: clip_updates_of(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.clip_updates_of(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
    AS $$
  select copypaste.clip_meta(c.id) || jsonb_build_object(
    'last_save_id', c.last_save_id,
    'has_crdt_state', c.crdt_state is not null,
    'clip_files', copypaste.clip_files_of(c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

--
-- Name: confirm_clip_file_as_authorized(uuid, boolean, text, uuid, text, bigint, integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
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

--
-- Name: correct_stored_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.correct_stored_bytes() RETURNS bigint
    LANGUAGE sql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select pg_advisory_xact_lock(hashtext('copypaste.correct_stored_bytes'));
  select copypaste.add_lacking_stored_bytes();
$$;

--
-- Name: correct_truncated_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.correct_truncated_bytes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
begin
  perform copypaste.add_lacking_stored_bytes();
  return null;
end;
$$;

--
-- Name: count_due_storage_objects(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.count_due_storage_objects() RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select count(*)::int from copypaste.storage_gc where delete_after <= now()
$$;

--
-- Name: count_file_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.count_file_bytes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  added bigint := 0;
  removed bigint := 0;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    select coalesce(sum(size) filter (where uploaded), 0) into added from new_rows;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    select coalesce(sum(size) filter (where uploaded), 0) into removed from old_rows;
  end if;
  if added <> removed then
    insert into copypaste.stored_bytes (bytes) values (added - removed);
  end if;
  return null;
end;
$$;

--
-- Name: count_queued_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.count_queued_bytes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  added bigint := 0;
  removed bigint := 0;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    select coalesce(sum(size), 0) into added from new_rows;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    select coalesce(sum(size), 0) into removed from old_rows;
  end if;
  if added <> removed then
    insert into copypaste.stored_bytes (bytes) values (added - removed);
  end if;
  return null;
end;
$$;

--
-- Name: create_clip(text, text, text, text, uuid, boolean, text, text, jsonb, boolean, text, timestamp with time zone, uuid, integer, jsonb, bigint, text, bigint); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid DEFAULT NULL::uuid, p_kept_days integer DEFAULT NULL::integer, p_entry_key jsonb DEFAULT NULL::jsonb, p_max_database_bytes bigint DEFAULT NULL::bigint, p_address text DEFAULT NULL::text, p_address_bytes bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  made copypaste.clips;
begin
  if p_write_proof_hash is null and p_key_slots is not null then
    raise exception 'Only an encrypted clip, with a write proof, has slots' using errcode = '22023';
  end if;
  if exists (select from copypaste.clips where slug = p_slug) then
    return null;
  end if;
  if p_max_database_bytes is not null
    and copypaste.database_size_bytes() >= p_max_database_bytes then
    raise exception 'The database is as large as it may get'
      using errcode = 'PT409', hint = 'siteFull';
  end if;
  perform copypaste.spend_address_budget(
    p_address,
    'clips',
    1024 + coalesce(octet_length(p_content), 0) + coalesce(octet_length(p_crdt_state), 0)
      + coalesce(octet_length(p_crdt_snapshot), 0),
    p_address_bytes
  );
  insert into copypaste.clips (
    slug, content, crdt_state, crdt_snapshot, last_save_id, encrypted, key_id, write_proof_hash,
    burn_after_read, owner_token_hash, expires_at, kept_days, entry_public_key, entry_private_key
  ) values (
    p_slug, p_content, p_crdt_state, p_crdt_snapshot, p_last_save_id, p_encrypted, p_key_id,
    p_write_proof_hash, p_burn_after_read, p_owner_token_hash, p_expires_at, p_kept_days,
    p_entry_key ->> 'public_key', p_entry_key ->> 'private_key'
  )
  on conflict (slug) do nothing
  returning * into made;
  if not found then
    return null;
  end if;
  if p_write_proof_hash is not null then
    perform copypaste.insert_key_slots(made.id, made.key_id, p_key_slots);
  end if;
  perform copypaste.record_clip_request(p_idempotency_key, made.id, 'create', made.version);
  return to_jsonb(made) - 'entry_private_key';
end;
$$;

--
-- Name: database_size_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.database_size_bytes() RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select pg_database_size(current_database())
$$;

--
-- Name: delete_clip(uuid, timestamp with time zone); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.delete_clip(p_clip_id uuid, p_delete_after timestamp with time zone DEFAULT now()) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
-- Name: delete_clip_as_authorized(uuid, boolean, text, timestamp with time zone, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
  deleted jsonb;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'changed');
  end if;
  deleted := copypaste.channel_subject_of(p_clip_id);
  perform copypaste.delete_clip(p_clip_id, p_delete_after);
  perform copypaste.record_clip_request(p_idempotency_key, p_clip_id, 'delete', null);
  return jsonb_build_object('status', 'ok', 'announce_on', deleted);
end;
$$;

--
-- Name: delete_expired_clip(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.delete_expired_clip(p_clip_id uuid) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
-- Name: drop_clip_entries_as_authorized(uuid, boolean, text, bigint, integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.drop_clip_entries_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_through bigint, p_count integer) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'changed');
  end if;
  if not copypaste.take_clip_entries(p_clip_id, p_through, p_count) then
    return jsonb_build_object('status', 'entriesChanged');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'pending_entries', (select count(*) from copypaste.clip_entries where clip_id = p_clip_id),
    'announce_on', copypaste.channel_subject_of(p_clip_id)
  );
end;
$$;

--
-- Name: drop_clip_links(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.drop_clip_links() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
begin
  delete from copypaste.clip_links where clip_id = new.id;
  return new;
end;
$$;

--
-- Name: drop_folded_updates(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.drop_folded_updates() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
    AS $$
  select coalesce(sum(bytes), 0)::bigint from copypaste.stored_bytes
$$;

--
-- Name: find_and_count_applied_request(uuid, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_and_count_applied_request(p_key uuid, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  kept copypaste.clip_requests;
begin
  select * into kept from copypaste.clip_requests
    where idempotency_key = p_key and expires_at > now();
  if not found then
    return null;
  end if;
  if kept.kind = 'reveal' and p_reads is not null then
    update copypaste.clip_requests set replays = replays + 1
      where idempotency_key = p_key
      returning replays into kept.replays;
    perform copypaste.spend_read_budget(
      p_reads, kept.answer, case when kept.replays > 3 then 'text' else 'replay' end
    );
  end if;
  return jsonb_build_object(
    'clip_id', kept.clip_id, 'kind', kept.kind, 'version', kept.version, 'answer', kept.answer
  );
end;
$$;

--
-- Name: find_and_renew_clip(text, text[], timestamp with time zone, integer, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_and_renew_clip(p_slug text, p_write_proof_hashes text[], p_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_version integer DEFAULT NULL::integer, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  answer jsonb;
begin
  perform copypaste.renew_kept_while_used(c.id) from copypaste.clips c
    where c.slug = p_slug
      and (c.write_proof_hash is null or c.write_proof_hash = any(p_write_proof_hashes));
  -- One statement, on one snapshot (its helpers are stable, so read on it too): a clip deleted
  -- or made again meanwhile is read whole or not at all, never half from each.
  select case
    when c.created_at = p_created_at and c.version = p_version
      then jsonb_build_object('held', true, 'clip', copypaste.clip_meta(c.id))
    else jsonb_build_object('held', false, 'clip', copypaste.whole_clip(c.id))
  end
    into answer
    from copypaste.clips c where c.slug = p_slug;
  -- An expired clip is gone to every request, which deletes it, its day spent or not.
  if (answer #>> '{clip,expires_at}')::timestamptz > now() then
    perform copypaste.spend_read_budget(
      p_reads, answer, case when (answer ->> 'held')::boolean then 'row' else 'text' end
    );
  end if;
  return answer;
end;
$$;

--
-- Name: find_and_renew_clip_by_link(text, text[], boolean, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_and_renew_clip_by_link(p_token_hash text, p_renewing_kinds text[], p_with_text boolean, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  found_link copypaste.clip_links;
  answer jsonb;
begin
  select l.* into found_link
    from copypaste.clip_links l
    join copypaste.clips c on c.id = l.clip_id
    where l.token_hash = p_token_hash and c.expires_at > now();
  if not found then
    return null;
  end if;
  if found_link.kind = any(p_renewing_kinds) then
    perform copypaste.renew_kept_while_used(found_link.clip_id);
  end if;
  -- One statement, on one snapshot: the clip read holds the link, or nothing is read.
  select jsonb_build_object(
    'link', jsonb_build_object(
      'link_id', found_link.link_id, 'kind', found_link.kind,
      'read_slot', found_link.read_slot, 'entry_key_mac', found_link.entry_key_mac
    ),
    'clip', case when p_with_text then copypaste.whole_clip(c.id)
      else copypaste.clip_without_text(c.id)
    end
  )
    into answer
    from copypaste.clips c
    where c.id = found_link.clip_id
      and exists (
        select from copypaste.clip_links l
        where l.clip_id = found_link.clip_id and l.link_id = found_link.link_id
      );
  perform copypaste.spend_read_budget(
    p_reads, answer, case when p_with_text then 'text' else 'row' end
  );
  return answer;
end;
$$;

--
-- Name: find_clip_catch_up(uuid, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_clip_catch_up(p_clip_id uuid, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  answer jsonb;
begin
  select copypaste.clip_meta(c.id) || jsonb_build_object(
    'crdt_snapshot', c.crdt_snapshot,
    'clip_updates', copypaste.clip_updates_of(c.id)
  )
    into answer
    from copypaste.clips c where c.id = p_clip_id;
  perform copypaste.spend_read_budget(p_reads, answer, 'text');
  return answer;
end;
$$;

--
-- Name: find_clip_entries(uuid, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_clip_entries(p_clip_id uuid, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  answer jsonb;
begin
  select jsonb_build_object(
    'entry_key', case when c.key_id is not null then jsonb_build_object(
      'key_id', c.key_id,
      'public_key', c.entry_public_key,
      'private_key', c.entry_private_key
    ) end,
    'entries', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object('seq', e.seq, 'key_id', e.key_id, 'entry', e.entry) order by e.seq
        )
        from copypaste.clip_entries e where e.clip_id = c.id
      ),
      '[]'::jsonb
    ),
    'links', copypaste.clip_links_of(c.id)
  )
    into answer
    from copypaste.clips c where c.id = p_clip_id;
  perform copypaste.spend_read_budget(
    p_reads, answer, case when answer -> 'entries' = '[]'::jsonb then 'row' else 'text' end
  );
  return answer;
end;
$$;

--
-- Name: find_clip_without_text(text, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.find_clip_without_text(p_slug text, p_reads jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  answer jsonb;
begin
  select copypaste.clip_without_text(c.id) into answer from copypaste.clips c where c.slug = p_slug;
  -- An expired clip is gone to every request, which deletes it, its day spent or not.
  if (answer ->> 'expires_at')::timestamptz > now() then
    perform copypaste.spend_read_budget(p_reads, answer, 'row');
  end if;
  return answer;
end;
$$;

--
-- Name: fold_stored_bytes(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.fold_stored_bytes() RETURNS integer
    LANGUAGE sql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  with taken as (
    select seq from copypaste.stored_bytes for update skip locked
  ),
  folded as (
    delete from copypaste.stored_bytes
      where seq in (select seq from taken) and (select count(*) from taken) > 1
      returning bytes
  ),
  summed as (
    insert into copypaste.stored_bytes (bytes)
      select sum(bytes) from folded having count(*) > 0 and sum(bytes) <> 0
  )
  select count(*)::int from folded
$$;

--
-- Name: forget_last_save(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.forget_last_save() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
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
-- Name: insert_key_slots(uuid, text, jsonb); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.insert_key_slots(p_clip_id uuid, p_key_id text, p_slots jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
begin
  if coalesce(jsonb_typeof(p_slots), '') <> 'array' or jsonb_array_length(p_slots) = 0
    or (select count(*) from jsonb_array_elements(p_slots) e where e ->> 'kind' = 'passphrase') > 1
    or (select count(*) from jsonb_array_elements(p_slots) e where e ->> 'kind' = 'link') > 8
  then
    raise exception 'An encrypted clip has a slot, one passphrase slot and 8 link slots at most'
      using errcode = '22023';
  end if;
  insert into copypaste.clip_key_slots
      (clip_id, key_id, slot_id, kind, salt, kdf_iterations, wrapped_root, sealed_secret)
    select p_clip_id, p_key_id, s.slot_id, s.kind, s.salt, s.kdf_iterations, s.wrapped_root,
        s.sealed_secret
      from jsonb_array_elements(p_slots) with ordinality as e(slot, n),
        jsonb_to_record(e.slot) as s(
          slot_id uuid, kind text, salt text, kdf_iterations int, wrapped_root text,
          sealed_secret text
        )
      -- In the order given, which the slots' seq keeps.
      order by e.n;
end;
$$;

--
-- Name: is_copy_path_of(text, text); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.is_copy_path_of(p_copy_path text, p_storage_path text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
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
    elsif new.kept_while_used
      and copypaste.kept_while_used_is_due(new.expires_at, new.kept_days) then
      new.expires_at := now() + make_interval(days => new.kept_days);
    end if;
  end if;
  return new;
end;
$$;

--
-- Name: kept_while_used_is_due(timestamp with time zone, integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.kept_while_used_is_due(p_expires_at timestamp with time zone, p_kept_days integer) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select coalesce(
    p_expires_at < now() + copypaste.kept_while_used_renew_below(p_kept_days),
    false
  )
$$;

--
-- Name: kept_while_used_renew_below(integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.kept_while_used_renew_below(p_kept_days integer) RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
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
    SET "TimeZone" TO 'UTC'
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
  delete from copypaste.address_budgets where day < current_date;
  delete from copypaste.site_reads where day < current_date;
  perform copypaste.correct_stored_bytes();
  perform copypaste.fold_stored_bytes();
  return deleted;
end;
$$;

--
-- Name: record_clip_request(uuid, uuid, text, integer, jsonb, timestamp with time zone); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.record_clip_request(p_key uuid, p_clip_id uuid, p_kind text, p_version integer, p_answer jsonb DEFAULT NULL::jsonb, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
begin
  if p_key is null then
    return;
  end if;
  insert into copypaste.clip_requests
    (idempotency_key, clip_id, kind, version, answer, expires_at)
    values (
      p_key, p_clip_id, p_kind, p_version, p_answer,
      least(coalesce(p_expires_at, 'infinity'), now() + interval '24 hours')
    )
  on conflict (idempotency_key) do update
    set clip_id = excluded.clip_id, kind = excluded.kind, version = excluded.version,
        answer = excluded.answer,
        expires_at = excluded.expires_at;
end;
$$;

--
-- Name: refuse_encryption_change_with_files(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.refuse_encryption_change_with_files() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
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
-- Name: refuse_write_proof_without_new_key(); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.refuse_write_proof_without_new_key() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
begin
  raise exception 'A new write proof takes a new key id' using errcode = '22023';
end;
$$;

--
-- Name: register_clip_file_as_authorized(uuid, boolean, uuid, text, text, text, text, bigint, integer, interval, timestamp with time zone, interval, text, text, bigint, uuid, text, bigint, bigint); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_key_id text, p_wrapped_key text, p_max_stored_bytes bigint DEFAULT NULL::bigint, p_idempotency_key uuid DEFAULT NULL::uuid, p_address text DEFAULT NULL::text, p_address_bytes bigint DEFAULT NULL::bigint, p_address_row_bytes bigint DEFAULT NULL::bigint) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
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
  if p_max_stored_bytes is not null then
    -- Taken after the clip's lock, as nothing takes them the other way round; held to commit.
    perform pg_advisory_xact_lock(hashtext('copypaste.file_storage'));
    perform copypaste.fold_stored_bytes();
    if copypaste.file_storage_bytes() + p_size > p_max_stored_bytes then
      return 'storageFull';
    end if;
  end if;
  perform copypaste.spend_address_budget(p_address, 'files', p_size, p_address_bytes);
  perform copypaste.spend_address_budget(
    p_address, 'clips', 1024 + octet_length(p_name) + octet_length(p_mime), p_address_row_bytes
  );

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

--
-- Name: rekey_clip_as_authorized(uuid, boolean, integer, text, uuid[], jsonb, text, text, jsonb, jsonb, jsonb, uuid, jsonb, text, bigint, bigint); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.rekey_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_version integer, p_expect_key_id text, p_expect_slot_ids uuid[], p_change jsonb, p_new_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_file_keys jsonb, p_links jsonb, p_idempotency_key uuid DEFAULT NULL::uuid, p_entry_key jsonb DEFAULT NULL::jsonb, p_address text DEFAULT NULL::text, p_address_bytes bigint DEFAULT NULL::bigint, p_address_rewrite_bytes bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
  at_version int;
  live uuid[];
begin
  if (select count(*) from jsonb_object_keys(p_change)) <> 4
    or not p_change ?& array['content', 'crdt_state', 'crdt_snapshot', 'last_save_id']
    or (p_new_key_id is null) <> (p_write_proof_hash is null)
    or (p_new_key_id is null
      and (p_key_slots is not null or p_file_keys is not null or p_entry_key is not null))
    or p_expect_slot_ids is null
    or jsonb_typeof(p_links) is distinct from 'array'
  then
    raise exception
      'A rekey takes the whole text, the slots and links it replaces, and slots, file keys and an entry key only with a key'
      using errcode = '22023';
  end if;
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id, version into burn, clip_key_id, at_version
    from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read then
    return jsonb_build_object('status', 'changed');
  end if;
  if clip_key_id is distinct from p_expect_key_id then
    return jsonb_build_object('status', 'encryption');
  end if;
  -- A slot added or revoked since: the device decided what to keep from others: first, as
  -- it moved the version too, and the device decides again from the clip it loads for it.
  if (
    select coalesce(array_agg(s.slot_id order by s.slot_id), '{}')
    from copypaste.clip_key_slots s where s.clip_id = p_clip_id
  ) is distinct from (
    select coalesce(array_agg(x order by x), '{}') from unnest(p_expect_slot_ids) x
  ) then
    return jsonb_build_object('status', 'slotsChanged');
  end if;
  if at_version <> p_version then
    return jsonb_build_object('status', 'stale');
  end if;
  -- At its version, the clip holds the links the device saw: other kinds are another device's
  -- doing, which the device loads and replaces again.
  if (
    select coalesce(array_agg(l.kind order by l.kind), '{}')
    from copypaste.clip_links l where l.clip_id = p_clip_id
  ) is distinct from (
    select coalesce(array_agg(e ->> 'kind' order by e ->> 'kind'), '{}')
    from jsonb_array_elements(p_links) e
  ) then
    return jsonb_build_object('status', 'linksChanged');
  end if;
  -- Read once: a file that stops being live after is still wrapped again, never left behind.
  select coalesce(array_agg(f.id order by f.id), '{}') into live
    from copypaste.clip_files f
    where f.clip_id = p_clip_id
      and copypaste.clip_file_is_live(f.uploaded, f.confirm_by, f.expires_at);
  if p_new_key_id is not null and live is distinct from (
    select coalesce(array_agg(k::uuid order by k::uuid), '{}')
    from jsonb_object_keys(coalesce(p_file_keys, '{}')) k
  ) then
    return jsonb_build_object('status', 'filesChanged');
  end if;
  if exists (select from copypaste.clip_entries where clip_id = p_clip_id) then
    return jsonb_build_object('status', 'entriesPending');
  end if;

  delete from copypaste.clip_files where clip_id = p_clip_id and id <> all (live);
  delete from copypaste.clip_key_slots where clip_id = p_clip_id;
  perform copypaste.update_clip_at_version(
    p_clip_id,
    p_version,
    p_change || jsonb_build_object('snapshot_version', p_version + 1),
    p_idempotency_key,
    'rekey',
    p_address,
    p_address_bytes,
    p_address_rewrite_bytes
  );
  -- The key changes here alone, beside its slots and its files' keys (clip_change_columns).
  update copypaste.clips set
    encrypted = p_new_key_id is not null, key_id = p_new_key_id, write_proof_hash = p_write_proof_hash,
    entry_public_key = p_entry_key ->> 'public_key',
    entry_private_key = p_entry_key ->> 'private_key'
  where id = p_clip_id;
  if p_new_key_id is not null then
    update copypaste.clip_files f
      set key_id = p_new_key_id, wrapped_key = p_file_keys ->> f.id::text
      where f.clip_id = p_clip_id;
    perform copypaste.insert_key_slots(p_clip_id, p_new_key_id, p_key_slots);
  end if;
  -- Each of its links replaced, in the order given: dropped here, not left to clips_drop_links,
  -- which a rekey that keeps the clip unencrypted (its key_id null before and after) never fires.
  delete from copypaste.clip_links where clip_id = p_clip_id;
  insert into copypaste.clip_links (
    clip_id, link_id, kind, token_hash, secret, key_id, read_slot, entry_key_mac
  )
    select p_clip_id, (e ->> 'link_id')::uuid, e ->> 'kind', e ->> 'token_hash', e ->> 'secret',
      p_new_key_id, e ->> 'read_slot', e ->> 'entry_key_mac'
    from jsonb_array_elements(p_links) with ordinality as l(e, n)
    order by n;
  return jsonb_build_object('status', 'ok', 'clip', copypaste.clip_meta(p_clip_id));
end;
$$;

--
-- Name: remove_clip_file_as_authorized(uuid, boolean, text, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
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

--
-- Name: remove_clip_link_as_authorized(uuid, boolean, text, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.remove_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
  taken boolean;
  before jsonb;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id into burn, clip_key_id from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'changed');
  end if;
  before := copypaste.channel_subject_of(p_clip_id);
  delete from copypaste.clip_links where link_id = p_link_id and clip_id = p_clip_id;
  taken := found;
  if taken then
    update copypaste.clips set version = version + 1, updated_at = now() where id = p_clip_id;
  end if;
  return jsonb_build_object(
    'status', 'ok', 'taken', taken, 'links', copypaste.clip_links_of(p_clip_id),
    'announce_on', before
  );
end;
$$;

--
-- Name: remove_pending_clip_file_as_authorized(uuid, boolean, text, uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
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

--
-- Name: renew_kept_while_used(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.renew_kept_while_used(p_clip_id uuid) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  update copypaste.clips set expires_at = now() + make_interval(days => kept_days)
    where id = (
      select id from copypaste.clips
      where id = p_clip_id and kept_while_used and expires_at > now()
        and copypaste.kept_while_used_is_due(expires_at, kept_days)
      for update skip locked
    );
$$;

--
-- Name: send_clip_entry_as_authorized(uuid, boolean, text, uuid, text, integer, integer, uuid, text, bigint); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.send_clip_entry_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid, p_entry text, p_max_entries integer, p_max_bytes integer, p_idempotency_key uuid DEFAULT NULL::uuid, p_address text DEFAULT NULL::text, p_address_bytes bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  burn boolean;
  clip_key_id text;
  clip_slug text;
  at_version int;
  held int;
  held_bytes bigint;
  made bigint;
begin
  if not copypaste.lock_live_clip(p_clip_id) then
    return jsonb_build_object('status', 'gone');
  end if;
  select burn_after_read, key_id, slug, version into burn, clip_key_id, clip_slug, at_version
    from copypaste.clips where id = p_clip_id;
  if burn <> p_burn_after_read or not exists (
    select from copypaste.clip_links
    where clip_id = p_clip_id and link_id = p_link_id and kind = 'write'
  ) then
    return jsonb_build_object('status', 'changed');
  end if;
  if clip_key_id is distinct from p_key_id then
    return jsonb_build_object('status', 'encryption');
  end if;
  -- A copy of this request that waited for the lock while its first sent the entry: the record
  -- of an entry sent, never another write's under the same key.
  if exists (
    select from copypaste.clip_requests
    where idempotency_key = p_idempotency_key and clip_id = p_clip_id and expires_at > now()
      and kind = 'send_entry'
  ) then
    return jsonb_build_object('status', 'replayed');
  end if;
  select count(*), coalesce(sum(octet_length(entry)), 0) into held, held_bytes
    from copypaste.clip_entries where clip_id = p_clip_id;
  if held + 1 > p_max_entries or held_bytes + octet_length(p_entry) > p_max_bytes then
    return jsonb_build_object('status', 'full');
  end if;
  perform copypaste.spend_address_budget(
    p_address, 'clips', octet_length(p_entry), p_address_bytes
  );

  insert into copypaste.clip_entries (clip_id, key_id, entry)
    values (p_clip_id, clip_key_id, p_entry)
    returning seq into made;
  perform copypaste.record_clip_request(
    p_idempotency_key, p_clip_id, 'send_entry', at_version, jsonb_build_object('entry', made)
  );
  return jsonb_build_object(
    'status', 'ok', 'seq', made, 'slug', clip_slug,
    'announce_on', copypaste.channel_subject_of(p_clip_id)
  );
end;
$$;

--
-- Name: site_reads_shard(text, date); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.site_reads_shard(p_address text, p_day date) RETURNS smallint
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select (get_byte(copypaste.address_budget_subject(p_address, p_day), 0) & 15)::smallint
$$;

--
-- Name: spend_address_budget(text, text, bigint, bigint); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.spend_address_budget(p_address text, p_kind text, p_amount bigint, p_limit bigint) RETURNS bigint
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  total bigint;
begin
  if p_address is null or p_limit is null or p_amount <= 0 then
    return null;
  end if;
  insert into copypaste.address_budgets as b (day, subject, kind, spent)
    values (
      current_date, copypaste.address_budget_subject(p_address, current_date), p_kind, p_amount
    )
  on conflict on constraint address_budgets_pkey do update set spent = b.spent + excluded.spent
  returning spent into total;
  if total > p_limit then
    raise exception 'This address has spent its day of %', p_kind
      using errcode = 'PT409',
        hint = case p_kind when 'reads' then 'addressReadsSpent' else 'addressBudgetSpent' end;
  end if;
  return total;
end;
$$;

--
-- Name: spend_read_budget(jsonb, jsonb, text); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.spend_read_budget(p_reads jsonb, p_answer jsonb, p_sent text) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  day_bytes bigint := (p_reads ->> 'address_bytes')::bigint;
  sent bigint;
  total bigint;
begin
  if p_reads is null or p_answer is null then
    return;
  end if;
  sent := octet_length(p_answer::text);
  total := copypaste.spend_address_budget(
    p_reads ->> 'address', 'reads', sent,
    -- A replay is counted, against no limit (a null one would count nothing).
    case p_sent when 'text' then day_bytes when 'row' then 4 * day_bytes
      else 9223372036854775807 end
  );
  if total is not null and least(total, day_bytes) > least(total - sent, day_bytes) then
    insert into copypaste.site_reads as s (day, shard, bytes)
      values (
        current_date, copypaste.site_reads_shard(p_reads ->> 'address', current_date),
        least(total, day_bytes) - least(total - sent, day_bytes)
      )
    on conflict on constraint site_reads_pkey do update set bytes = s.bytes + excluded.bytes;
  end if;
  if p_sent = 'text' and (p_reads ->> 'site_bytes') is not null and (
    select sum(bytes) from copypaste.site_reads where day = current_date
  ) > (p_reads ->> 'site_bytes')::bigint then
    raise exception 'This site has sent as much of its clips as it may today'
      using errcode = 'PT409', hint = 'siteReadsSpent';
  end if;
end;
$$;

--
-- Name: take_clip_entries(uuid, bigint, integer); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.take_clip_entries(p_clip_id uuid, p_through bigint, p_count integer) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
begin
  if p_count is null or p_count < 1 or (
    select count(*) from copypaste.clip_entries where clip_id = p_clip_id and seq <= p_through
  ) <> p_count then
    return false;
  end if;
  delete from copypaste.clip_entries where clip_id = p_clip_id and seq <= p_through;
  return true;
end;
$$;

--
-- Name: update_clip_at_version(uuid, integer, jsonb, uuid, text, text, bigint, bigint); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid DEFAULT NULL::uuid, p_kind text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_address_bytes bigint DEFAULT NULL::bigint, p_address_rewrite_bytes bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
declare
  unknown text;
  moved int;
  growth bigint;
begin
  select k into unknown from jsonb_object_keys(p_change) k
    where k <> all (copypaste.clip_change_columns()) limit 1;
  if found then
    raise exception 'update_clip_at_version can''t change %', unknown using errcode = '22023';
  end if;
  if p_idempotency_key is not null
    and coalesce(p_kind <> all (array['save', 'change_expiry', 'rekey']), true) then
    raise exception 'update_clip_at_version keeps no request of the kind %', p_kind
      using errcode = '22023';
  end if;
  if not copypaste.lock_live_clip(p_clip_id) then
    return null;
  end if;
  if p_address is not null then
    growth := copypaste.clip_change_growth(p_clip_id, p_version, p_change);
    if growth is null then
      return null;
    end if;
    perform copypaste.spend_address_budget(p_address, 'clips', growth, p_address_bytes);
    perform copypaste.spend_address_budget(
      p_address, 'rewrites', copypaste.clip_change_written(p_change), p_address_rewrite_bytes
    );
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
  perform copypaste.record_clip_request(p_idempotency_key, p_clip_id, p_kind, moved);
  return copypaste.clip_meta(p_clip_id);
end;
$$;

--
-- Name: whole_clip(uuid); Type: FUNCTION; Schema: copypaste; Owner: -
--

CREATE FUNCTION copypaste.whole_clip(p_clip_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    SET "TimeZone" TO 'UTC'
    AS $$
  select to_jsonb(c) - 'entry_private_key' || jsonb_build_object(
    'clip_files', copypaste.clip_files_of(c.id),
    'clip_key_slots', copypaste.clip_key_slots_of(c.id),
    'clip_links', copypaste.clip_links_of(c.id),
    'clip_updates', copypaste.clip_updates_of(c.id),
    'pending_entries', (select count(*) from copypaste.clip_entries e where e.clip_id = c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: address_budgets; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.address_budgets (
    day date NOT NULL,
    subject bytea NOT NULL,
    kind text NOT NULL,
    spent bigint NOT NULL,
    CONSTRAINT address_budgets_kind_check CHECK ((kind = ANY (ARRAY['files'::text, 'clips'::text, 'rewrites'::text, 'reads'::text]))),
    CONSTRAINT address_budgets_spent_check CHECK ((spent > 0))
);

--
-- Name: clip_entries; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_entries (
    clip_id uuid NOT NULL,
    seq bigint NOT NULL,
    key_id text,
    entry text NOT NULL,
    CONSTRAINT clip_entries_size CHECK (((octet_length(entry) >= 1) AND (octet_length(entry) <= 87508)))
);

--
-- Name: clip_entries_seq_seq; Type: SEQUENCE; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_entries ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME copypaste.clip_entries_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- Name: clip_files; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    clip_id uuid NOT NULL,
    seq bigint NOT NULL,
    storage_path text NOT NULL,
    name text NOT NULL,
    mime text NOT NULL,
    size bigint NOT NULL,
    uploaded boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    confirm_by timestamp with time zone NOT NULL,
    expires_at timestamp with time zone,
    key_id text,
    wrapped_key text,
    CONSTRAINT clip_files_expires_iff_uploaded CHECK ((uploaded = (expires_at IS NOT NULL))),
    CONSTRAINT clip_files_mime_length CHECK ((char_length(mime) <= 200)),
    CONSTRAINT clip_files_name_length CHECK (((char_length(name) >= 1) AND (char_length(name) <= 2048))),
    CONSTRAINT clip_files_size CHECK (((size > 0) AND (size <= '4296802304'::bigint))),
    CONSTRAINT clip_files_wrapped_key_check CHECK (((wrapped_key ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(wrapped_key) = 80))),
    CONSTRAINT clip_files_wrapped_key_iff_key_id CHECK (((key_id IS NULL) = (wrapped_key IS NULL)))
);

--
-- Name: clip_files_seq_seq; Type: SEQUENCE; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_files ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME copypaste.clip_files_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- Name: clip_key_slots; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_key_slots (
    clip_id uuid NOT NULL,
    key_id text NOT NULL,
    slot_id uuid NOT NULL,
    seq bigint NOT NULL,
    kind text NOT NULL,
    salt text NOT NULL,
    kdf_iterations integer,
    wrapped_root text NOT NULL,
    sealed_secret text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT clip_key_slots_kdf_iterations_check CHECK ((kdf_iterations = 600000)),
    CONSTRAINT clip_key_slots_kdf_iterations_iff_passphrase CHECK (((kind = 'passphrase'::text) = (kdf_iterations IS NOT NULL))),
    CONSTRAINT clip_key_slots_kind_check CHECK ((kind = ANY (ARRAY['passphrase'::text, 'link'::text]))),
    CONSTRAINT clip_key_slots_salt_check CHECK ((salt ~ '^[A-Za-z0-9+/]{22}==$'::text)),
    CONSTRAINT clip_key_slots_sealed_secret_check CHECK (((sealed_secret ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(sealed_secret) = 68))),
    CONSTRAINT clip_key_slots_sealed_secret_iff_link CHECK (((kind = 'link'::text) = (sealed_secret IS NOT NULL))),
    CONSTRAINT clip_key_slots_wrapped_root_check CHECK (((wrapped_root ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(wrapped_root) = 80)))
);

--
-- Name: clip_key_slots_seq_seq; Type: SEQUENCE; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_key_slots ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME copypaste.clip_key_slots_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- Name: clip_links; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_links (
    link_id uuid NOT NULL,
    clip_id uuid NOT NULL,
    seq bigint NOT NULL,
    kind text NOT NULL,
    token_hash text NOT NULL,
    secret text NOT NULL,
    key_id text,
    read_slot text,
    entry_key_mac text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT clip_links_entry_key_mac_check CHECK (((entry_key_mac ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(entry_key_mac) = 44))),
    CONSTRAINT clip_links_entry_key_mac_iff_encrypted_write CHECK ((((kind = 'write'::text) AND (key_id IS NOT NULL)) = (entry_key_mac IS NOT NULL))),
    CONSTRAINT clip_links_kind_check CHECK ((kind = ANY (ARRAY['read'::text, 'write'::text]))),
    CONSTRAINT clip_links_read_slot_check CHECK (((read_slot ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(read_slot) = 80))),
    CONSTRAINT clip_links_read_slot_iff_encrypted_read CHECK ((((kind = 'read'::text) AND (key_id IS NOT NULL)) = (read_slot IS NOT NULL))),
    CONSTRAINT clip_links_secret_check CHECK (
CASE
    WHEN (key_id IS NULL) THEN (secret ~ '^[A-Za-z0-9_-]{22}$'::text)
    ELSE ((secret ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(secret) = 68))
END),
    CONSTRAINT clip_links_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);

--
-- Name: clip_links_seq_seq; Type: SEQUENCE; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_links ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME copypaste.clip_links_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- Name: clip_requests; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.clip_requests (
    idempotency_key uuid NOT NULL,
    clip_id uuid NOT NULL,
    kind text NOT NULL,
    version integer,
    answer jsonb,
    expires_at timestamp with time zone NOT NULL,
    replays integer DEFAULT 0 NOT NULL,
    CONSTRAINT clip_requests_kind_check CHECK ((kind = ANY (ARRAY['create'::text, 'save'::text, 'change_expiry'::text, 'rekey'::text, 'add_key_slot'::text, 'delete'::text, 'reveal'::text, 'add_link'::text, 'send_entry'::text, 'register_file'::text]))),
    CONSTRAINT clip_requests_version_by_kind CHECK (((version IS NULL) = (kind = ANY (ARRAY['delete'::text, 'reveal'::text, 'register_file'::text]))))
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
    key_id text,
    write_proof_hash text,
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
    entry_public_key text,
    entry_private_key text,
    CONSTRAINT clips_burn_version_check CHECK ((burn_version >= 0)),
    CONSTRAINT clips_content_size CHECK ((octet_length(content) <= 873852)),
    CONSTRAINT clips_crdt_snapshot_size CHECK ((octet_length(crdt_snapshot) <= 65536)),
    CONSTRAINT clips_crdt_state_size CHECK ((octet_length(crdt_state) <= 2796240)),
    CONSTRAINT clips_entry_key_iff_encrypted CHECK ((encrypted = (entry_public_key IS NOT NULL))),
    CONSTRAINT clips_entry_keys_together CHECK (((entry_public_key IS NULL) = (entry_private_key IS NULL))),
    CONSTRAINT clips_entry_private_key_check CHECK (((entry_private_key ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(entry_private_key) = 80))),
    CONSTRAINT clips_entry_public_key_check CHECK (((entry_public_key ~ '^[A-Za-z0-9+/]*={0,2}$'::text) AND (char_length(entry_public_key) = 88))),
    CONSTRAINT clips_expiry_version_check CHECK ((expiry_version >= 0)),
    CONSTRAINT clips_kept_days_check CHECK (((kept_days >= 1) AND (kept_days <= 365))),
    CONSTRAINT clips_kept_days_iff_kept CHECK ((kept_while_used = (kept_days IS NOT NULL))),
    CONSTRAINT clips_key_id_iff_encrypted CHECK ((encrypted = (key_id IS NOT NULL))),
    CONSTRAINT clips_slug_check CHECK ((slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'::text)),
    CONSTRAINT clips_snapshot_version_check CHECK (((snapshot_version >= 0) AND (snapshot_version <= version))),
    CONSTRAINT clips_version_check CHECK ((version >= 1)),
    CONSTRAINT clips_write_proof_hash_check CHECK ((write_proof_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT clips_write_proof_iff_encrypted CHECK ((encrypted = (write_proof_hash IS NOT NULL)))
);

--
-- Name: site_reads; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.site_reads (
    day date NOT NULL,
    shard smallint NOT NULL,
    bytes bigint NOT NULL,
    CONSTRAINT site_reads_bytes_check CHECK ((bytes >= 0)),
    CONSTRAINT site_reads_shard_check CHECK (((shard >= 0) AND (shard <= 15)))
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
-- Name: stored_bytes; Type: TABLE; Schema: copypaste; Owner: -
--

CREATE TABLE copypaste.stored_bytes (
    seq bigint NOT NULL,
    bytes bigint NOT NULL
);

--
-- Name: stored_bytes_seq_seq; Type: SEQUENCE; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.stored_bytes ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME copypaste.stored_bytes_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

--
-- Name: address_budgets address_budgets_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.address_budgets
    ADD CONSTRAINT address_budgets_pkey PRIMARY KEY (day, subject, kind);

--
-- Name: clip_entries clip_entries_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_entries
    ADD CONSTRAINT clip_entries_pkey PRIMARY KEY (clip_id, seq);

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
-- Name: clip_key_slots clip_key_slots_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_key_slots
    ADD CONSTRAINT clip_key_slots_pkey PRIMARY KEY (clip_id, slot_id);

--
-- Name: clip_links clip_links_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_links
    ADD CONSTRAINT clip_links_pkey PRIMARY KEY (clip_id, link_id);

--
-- Name: clip_links clip_links_token_hash_key; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_links
    ADD CONSTRAINT clip_links_token_hash_key UNIQUE (token_hash);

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
-- Name: clips clips_id_key_id_key; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clips
    ADD CONSTRAINT clips_id_key_id_key UNIQUE (id, key_id);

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
-- Name: site_reads site_reads_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.site_reads
    ADD CONSTRAINT site_reads_pkey PRIMARY KEY (day, shard);

--
-- Name: storage_gc storage_gc_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.storage_gc
    ADD CONSTRAINT storage_gc_pkey PRIMARY KEY (storage_path);

--
-- Name: stored_bytes stored_bytes_pkey; Type: CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.stored_bytes
    ADD CONSTRAINT stored_bytes_pkey PRIMARY KEY (seq);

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
-- Name: clip_key_slots_one_passphrase_idx; Type: INDEX; Schema: copypaste; Owner: -
--

CREATE UNIQUE INDEX clip_key_slots_one_passphrase_idx ON copypaste.clip_key_slots USING btree (clip_id) WHERE (kind = 'passphrase'::text);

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
-- Name: clip_files clip_files_correct_truncated; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clip_files_correct_truncated AFTER TRUNCATE ON copypaste.clip_files FOR EACH STATEMENT EXECUTE FUNCTION copypaste.correct_truncated_bytes();

--
-- Name: clip_files clip_files_count_deleted; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clip_files_count_deleted AFTER DELETE ON copypaste.clip_files REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION copypaste.count_file_bytes();

--
-- Name: clip_files clip_files_count_inserted; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clip_files_count_inserted AFTER INSERT ON copypaste.clip_files REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION copypaste.count_file_bytes();

--
-- Name: clip_files clip_files_count_updated; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clip_files_count_updated AFTER UPDATE ON copypaste.clip_files REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION copypaste.count_file_bytes();

--
-- Name: clip_files clip_files_queue_removed_object; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clip_files_queue_removed_object AFTER DELETE ON copypaste.clip_files FOR EACH ROW WHEN (old.uploaded) EXECUTE FUNCTION copypaste.queue_removed_file_object();

--
-- Name: clips clips_drop_folded_updates; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_drop_folded_updates AFTER UPDATE OF snapshot_version ON copypaste.clips FOR EACH ROW WHEN ((new.snapshot_version > old.snapshot_version)) EXECUTE FUNCTION copypaste.drop_folded_updates();

--
-- Name: clips clips_drop_links; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_drop_links AFTER UPDATE OF burn_after_read, key_id ON copypaste.clips FOR EACH ROW WHEN (((old.key_id IS DISTINCT FROM new.key_id) OR (new.burn_after_read AND (NOT old.burn_after_read)))) EXECUTE FUNCTION copypaste.drop_clip_links();

--
-- Name: clips clips_encryption_changes_without_files; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_encryption_changes_without_files BEFORE UPDATE OF encrypted ON copypaste.clips FOR EACH ROW WHEN ((old.encrypted IS DISTINCT FROM new.encrypted)) EXECUTE FUNCTION copypaste.refuse_encryption_change_with_files();

--
-- Name: clips clips_forget_last_save; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_forget_last_save BEFORE UPDATE OF version ON copypaste.clips FOR EACH ROW WHEN ((new.version IS DISTINCT FROM old.version)) EXECUTE FUNCTION copypaste.forget_last_save();

--
-- Name: clips clips_keep_while_used; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_keep_while_used BEFORE INSERT OR UPDATE ON copypaste.clips FOR EACH ROW EXECUTE FUNCTION copypaste.keep_while_used();

--
-- Name: clips clips_write_proof_moves_with_key; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER clips_write_proof_moves_with_key BEFORE UPDATE OF write_proof_hash ON copypaste.clips FOR EACH ROW WHEN (((old.write_proof_hash IS DISTINCT FROM new.write_proof_hash) AND (NOT (old.key_id IS DISTINCT FROM new.key_id)))) EXECUTE FUNCTION copypaste.refuse_write_proof_without_new_key();

--
-- Name: storage_gc storage_gc_correct_truncated; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER storage_gc_correct_truncated AFTER TRUNCATE ON copypaste.storage_gc FOR EACH STATEMENT EXECUTE FUNCTION copypaste.correct_truncated_bytes();

--
-- Name: storage_gc storage_gc_count_deleted; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER storage_gc_count_deleted AFTER DELETE ON copypaste.storage_gc REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION copypaste.count_queued_bytes();

--
-- Name: storage_gc storage_gc_count_inserted; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER storage_gc_count_inserted AFTER INSERT ON copypaste.storage_gc REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION copypaste.count_queued_bytes();

--
-- Name: storage_gc storage_gc_count_updated; Type: TRIGGER; Schema: copypaste; Owner: -
--

CREATE TRIGGER storage_gc_count_updated AFTER UPDATE ON copypaste.storage_gc REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION copypaste.count_queued_bytes();

--
-- Name: clip_entries clip_entries_clip_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_entries
    ADD CONSTRAINT clip_entries_clip_id_fkey FOREIGN KEY (clip_id) REFERENCES copypaste.clips(id) ON DELETE CASCADE;

--
-- Name: clip_entries clip_entries_clip_id_key_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_entries
    ADD CONSTRAINT clip_entries_clip_id_key_id_fkey FOREIGN KEY (clip_id, key_id) REFERENCES copypaste.clips(id, key_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;

--
-- Name: clip_files clip_files_clip_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_files
    ADD CONSTRAINT clip_files_clip_id_fkey FOREIGN KEY (clip_id) REFERENCES copypaste.clips(id) ON DELETE CASCADE;

--
-- Name: clip_files clip_files_clip_id_key_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_files
    ADD CONSTRAINT clip_files_clip_id_key_id_fkey FOREIGN KEY (clip_id, key_id) REFERENCES copypaste.clips(id, key_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;

--
-- Name: clip_key_slots clip_key_slots_clip_id_key_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_key_slots
    ADD CONSTRAINT clip_key_slots_clip_id_key_id_fkey FOREIGN KEY (clip_id, key_id) REFERENCES copypaste.clips(id, key_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;

--
-- Name: clip_links clip_links_clip_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_links
    ADD CONSTRAINT clip_links_clip_id_fkey FOREIGN KEY (clip_id) REFERENCES copypaste.clips(id) ON DELETE CASCADE;

--
-- Name: clip_updates clip_updates_clip_id_fkey; Type: FK CONSTRAINT; Schema: copypaste; Owner: -
--

ALTER TABLE ONLY copypaste.clip_updates
    ADD CONSTRAINT clip_updates_clip_id_fkey FOREIGN KEY (clip_id) REFERENCES copypaste.clips(id) ON DELETE CASCADE;

--
-- Name: address_budgets; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.address_budgets ENABLE ROW LEVEL SECURITY;

--
-- Name: clip_entries; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: clip_files; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_files ENABLE ROW LEVEL SECURITY;

--
-- Name: clip_key_slots; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_key_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: clip_links; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.clip_links ENABLE ROW LEVEL SECURITY;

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
-- Name: site_reads; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.site_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: storage_gc; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.storage_gc ENABLE ROW LEVEL SECURITY;

--
-- Name: stored_bytes; Type: ROW SECURITY; Schema: copypaste; Owner: -
--

ALTER TABLE copypaste.stored_bytes ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA copypaste; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA copypaste TO service_role;

--
-- Name: FUNCTION add_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link jsonb, p_max_links integer, p_replaces uuid, p_idempotency_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.add_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link jsonb, p_max_links integer, p_replaces uuid, p_idempotency_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.add_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link jsonb, p_max_links integer, p_replaces uuid, p_idempotency_key uuid) TO service_role;

--
-- Name: FUNCTION add_key_slot_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_expect_key_id text, p_slot jsonb, p_idempotency_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.add_key_slot_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_expect_key_id text, p_slot jsonb, p_idempotency_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.add_key_slot_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_expect_key_id text, p_slot jsonb, p_idempotency_key uuid) TO service_role;

--
-- Name: FUNCTION add_lacking_stored_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.add_lacking_stored_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.add_lacking_stored_bytes() TO service_role;

--
-- Name: FUNCTION address_budget_subject(p_address text, p_day date); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.address_budget_subject(p_address text, p_day date) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.address_budget_subject(p_address text, p_day date) TO service_role;

--
-- Name: FUNCTION append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid, p_beside uuid, p_entries_through bigint, p_entries_count integer, p_address text, p_address_bytes bigint, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid, p_beside uuid, p_entries_through bigint, p_entries_count integer, p_address text, p_address_bytes bigint, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.append_clip_update_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_after integer, p_update text, p_max_updates integer, p_max_bytes integer, p_save_id uuid, p_beside uuid, p_entries_through bigint, p_entries_count integer, p_address text, p_address_bytes bigint, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_copy_path text, p_copy_window interval); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_copy_path text, p_copy_window interval) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.begin_clip_file_copy_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_copy_path text, p_copy_window interval) TO service_role;

--
-- Name: FUNCTION burn_on_reveal(p_clip_id uuid, p_expect_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.burn_on_reveal(p_clip_id uuid, p_expect_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.burn_on_reveal(p_clip_id uuid, p_expect_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION channel_subject_of(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.channel_subject_of(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.channel_subject_of(p_clip_id uuid) TO service_role;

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
-- Name: FUNCTION clip_change_growth(p_clip_id uuid, p_version integer, p_change jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_change_growth(p_clip_id uuid, p_version integer, p_change jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_change_growth(p_clip_id uuid, p_version integer, p_change jsonb) TO service_role;

--
-- Name: FUNCTION clip_change_written(p_change jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_change_written(p_change jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_change_written(p_change jsonb) TO service_role;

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
-- Name: FUNCTION clip_key_slots_of(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_key_slots_of(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_key_slots_of(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION clip_links_of(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_links_of(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_links_of(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION clip_meta(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.clip_meta(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.clip_meta(p_clip_id uuid) TO service_role;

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
-- Name: FUNCTION confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.confirm_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid, p_storage_path text, p_size bigint, p_file_days integer) TO service_role;

--
-- Name: FUNCTION correct_stored_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.correct_stored_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.correct_stored_bytes() TO service_role;

--
-- Name: FUNCTION correct_truncated_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.correct_truncated_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.correct_truncated_bytes() TO service_role;

--
-- Name: FUNCTION count_due_storage_objects(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.count_due_storage_objects() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.count_due_storage_objects() TO service_role;

--
-- Name: FUNCTION count_file_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.count_file_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.count_file_bytes() TO service_role;

--
-- Name: FUNCTION count_queued_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.count_queued_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.count_queued_bytes() TO service_role;

--
-- Name: FUNCTION create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid, p_kept_days integer, p_entry_key jsonb, p_max_database_bytes bigint, p_address text, p_address_bytes bigint); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid, p_kept_days integer, p_entry_key jsonb, p_max_database_bytes bigint, p_address text, p_address_bytes bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.create_clip(p_slug text, p_content text, p_crdt_state text, p_crdt_snapshot text, p_last_save_id uuid, p_encrypted boolean, p_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_burn_after_read boolean, p_owner_token_hash text, p_expires_at timestamp with time zone, p_idempotency_key uuid, p_kept_days integer, p_entry_key jsonb, p_max_database_bytes bigint, p_address text, p_address_bytes bigint) TO service_role;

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
-- Name: FUNCTION delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.delete_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_delete_after timestamp with time zone, p_idempotency_key uuid) TO service_role;

--
-- Name: FUNCTION delete_expired_clip(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.delete_expired_clip(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.delete_expired_clip(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION drop_clip_entries_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_through bigint, p_count integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.drop_clip_entries_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_through bigint, p_count integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.drop_clip_entries_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_through bigint, p_count integer) TO service_role;

--
-- Name: FUNCTION drop_clip_links(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.drop_clip_links() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.drop_clip_links() TO service_role;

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
-- Name: FUNCTION find_and_count_applied_request(p_key uuid, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_and_count_applied_request(p_key uuid, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_and_count_applied_request(p_key uuid, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION find_and_renew_clip(p_slug text, p_write_proof_hashes text[], p_created_at timestamp with time zone, p_version integer, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_and_renew_clip(p_slug text, p_write_proof_hashes text[], p_created_at timestamp with time zone, p_version integer, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_and_renew_clip(p_slug text, p_write_proof_hashes text[], p_created_at timestamp with time zone, p_version integer, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION find_and_renew_clip_by_link(p_token_hash text, p_renewing_kinds text[], p_with_text boolean, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_and_renew_clip_by_link(p_token_hash text, p_renewing_kinds text[], p_with_text boolean, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_and_renew_clip_by_link(p_token_hash text, p_renewing_kinds text[], p_with_text boolean, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION find_clip_catch_up(p_clip_id uuid, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_clip_catch_up(p_clip_id uuid, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_clip_catch_up(p_clip_id uuid, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION find_clip_entries(p_clip_id uuid, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_clip_entries(p_clip_id uuid, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_clip_entries(p_clip_id uuid, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION find_clip_without_text(p_slug text, p_reads jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.find_clip_without_text(p_slug text, p_reads jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.find_clip_without_text(p_slug text, p_reads jsonb) TO service_role;

--
-- Name: FUNCTION fold_stored_bytes(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.fold_stored_bytes() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.fold_stored_bytes() TO service_role;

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
-- Name: FUNCTION insert_key_slots(p_clip_id uuid, p_key_id text, p_slots jsonb); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.insert_key_slots(p_clip_id uuid, p_key_id text, p_slots jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.insert_key_slots(p_clip_id uuid, p_key_id text, p_slots jsonb) TO service_role;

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
-- Name: FUNCTION kept_while_used_is_due(p_expires_at timestamp with time zone, p_kept_days integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.kept_while_used_is_due(p_expires_at timestamp with time zone, p_kept_days integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.kept_while_used_is_due(p_expires_at timestamp with time zone, p_kept_days integer) TO service_role;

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
-- Name: FUNCTION record_clip_request(p_key uuid, p_clip_id uuid, p_kind text, p_version integer, p_answer jsonb, p_expires_at timestamp with time zone); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.record_clip_request(p_key uuid, p_clip_id uuid, p_kind text, p_version integer, p_answer jsonb, p_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.record_clip_request(p_key uuid, p_clip_id uuid, p_kind text, p_version integer, p_answer jsonb, p_expires_at timestamp with time zone) TO service_role;

--
-- Name: FUNCTION refuse_encryption_change_with_files(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.refuse_encryption_change_with_files() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.refuse_encryption_change_with_files() TO service_role;

--
-- Name: FUNCTION refuse_write_proof_without_new_key(); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.refuse_write_proof_without_new_key() FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.refuse_write_proof_without_new_key() TO service_role;

--
-- Name: FUNCTION register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_key_id text, p_wrapped_key text, p_max_stored_bytes bigint, p_idempotency_key uuid, p_address text, p_address_bytes bigint, p_address_row_bytes bigint); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_key_id text, p_wrapped_key text, p_max_stored_bytes bigint, p_idempotency_key uuid, p_address text, p_address_bytes bigint, p_address_row_bytes bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.register_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_file_id uuid, p_storage_path text, p_upload_path text, p_name text, p_mime text, p_size bigint, p_max_files integer, p_link_window interval, p_confirm_by timestamp with time zone, p_upload_window interval, p_key_id text, p_wrapped_key text, p_max_stored_bytes bigint, p_idempotency_key uuid, p_address text, p_address_bytes bigint, p_address_row_bytes bigint) TO service_role;

--
-- Name: FUNCTION rekey_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_version integer, p_expect_key_id text, p_expect_slot_ids uuid[], p_change jsonb, p_new_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_file_keys jsonb, p_links jsonb, p_idempotency_key uuid, p_entry_key jsonb, p_address text, p_address_bytes bigint, p_address_rewrite_bytes bigint); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.rekey_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_version integer, p_expect_key_id text, p_expect_slot_ids uuid[], p_change jsonb, p_new_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_file_keys jsonb, p_links jsonb, p_idempotency_key uuid, p_entry_key jsonb, p_address text, p_address_bytes bigint, p_address_rewrite_bytes bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.rekey_clip_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_version integer, p_expect_key_id text, p_expect_slot_ids uuid[], p_change jsonb, p_new_key_id text, p_write_proof_hash text, p_key_slots jsonb, p_file_keys jsonb, p_links jsonb, p_idempotency_key uuid, p_entry_key jsonb, p_address text, p_address_bytes bigint, p_address_rewrite_bytes bigint) TO service_role;

--
-- Name: FUNCTION remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.remove_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid) TO service_role;

--
-- Name: FUNCTION remove_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.remove_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.remove_clip_link_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid) TO service_role;

--
-- Name: FUNCTION remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.remove_pending_clip_file_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_file_id uuid) TO service_role;

--
-- Name: FUNCTION renew_kept_while_used(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.renew_kept_while_used(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.renew_kept_while_used(p_clip_id uuid) TO service_role;

--
-- Name: FUNCTION send_clip_entry_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid, p_entry text, p_max_entries integer, p_max_bytes integer, p_idempotency_key uuid, p_address text, p_address_bytes bigint); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.send_clip_entry_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid, p_entry text, p_max_entries integer, p_max_bytes integer, p_idempotency_key uuid, p_address text, p_address_bytes bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.send_clip_entry_as_authorized(p_clip_id uuid, p_burn_after_read boolean, p_key_id text, p_link_id uuid, p_entry text, p_max_entries integer, p_max_bytes integer, p_idempotency_key uuid, p_address text, p_address_bytes bigint) TO service_role;

--
-- Name: FUNCTION site_reads_shard(p_address text, p_day date); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.site_reads_shard(p_address text, p_day date) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.site_reads_shard(p_address text, p_day date) TO service_role;

--
-- Name: FUNCTION spend_address_budget(p_address text, p_kind text, p_amount bigint, p_limit bigint); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.spend_address_budget(p_address text, p_kind text, p_amount bigint, p_limit bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.spend_address_budget(p_address text, p_kind text, p_amount bigint, p_limit bigint) TO service_role;

--
-- Name: FUNCTION spend_read_budget(p_reads jsonb, p_answer jsonb, p_sent text); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.spend_read_budget(p_reads jsonb, p_answer jsonb, p_sent text) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.spend_read_budget(p_reads jsonb, p_answer jsonb, p_sent text) TO service_role;

--
-- Name: FUNCTION take_clip_entries(p_clip_id uuid, p_through bigint, p_count integer); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.take_clip_entries(p_clip_id uuid, p_through bigint, p_count integer) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.take_clip_entries(p_clip_id uuid, p_through bigint, p_count integer) TO service_role;

--
-- Name: FUNCTION update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid, p_kind text, p_address text, p_address_bytes bigint, p_address_rewrite_bytes bigint); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid, p_kind text, p_address text, p_address_bytes bigint, p_address_rewrite_bytes bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.update_clip_at_version(p_clip_id uuid, p_version integer, p_change jsonb, p_idempotency_key uuid, p_kind text, p_address text, p_address_bytes bigint, p_address_rewrite_bytes bigint) TO service_role;

--
-- Name: FUNCTION whole_clip(p_clip_id uuid); Type: ACL; Schema: copypaste; Owner: -
--

REVOKE ALL ON FUNCTION copypaste.whole_clip(p_clip_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION copypaste.whole_clip(p_clip_id uuid) TO service_role;

--
-- Name: TABLE address_budgets; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.address_budgets TO service_role;

--
-- Name: TABLE clip_entries; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clip_entries TO service_role;

--
-- Name: SEQUENCE clip_entries_seq_seq; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON SEQUENCE copypaste.clip_entries_seq_seq TO service_role;

--
-- Name: TABLE clip_files; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clip_files TO service_role;

--
-- Name: SEQUENCE clip_files_seq_seq; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON SEQUENCE copypaste.clip_files_seq_seq TO service_role;

--
-- Name: TABLE clip_key_slots; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clip_key_slots TO service_role;

--
-- Name: SEQUENCE clip_key_slots_seq_seq; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON SEQUENCE copypaste.clip_key_slots_seq_seq TO service_role;

--
-- Name: TABLE clip_links; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.clip_links TO service_role;

--
-- Name: SEQUENCE clip_links_seq_seq; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON SEQUENCE copypaste.clip_links_seq_seq TO service_role;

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
-- Name: TABLE site_reads; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.site_reads TO service_role;

--
-- Name: TABLE storage_gc; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.storage_gc TO service_role;

--
-- Name: TABLE stored_bytes; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON TABLE copypaste.stored_bytes TO service_role;

--
-- Name: SEQUENCE stored_bytes_seq_seq; Type: ACL; Schema: copypaste; Owner: -
--

GRANT ALL ON SEQUENCE copypaste.stored_bytes_seq_seq TO service_role;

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

