-- migrate:up
-- Making, changing, rekeying and deleting a clip. Each write is conditional on what the API
-- checked it against (the version, the burn setting, the key), under the clip's row lock, and
-- keeps the request's Idempotency-Key in the same transaction (record_clip_request); the version
-- and `updated_at` move on the database's clock.

-- ---------- making and changing ----------

-- Whether a clip expiring at `p_expires_at` is still live, on the clock as it reads when asked,
-- not at the transaction's start.
create function copypaste.clip_is_live(p_expires_at timestamptz)
returns boolean
language sql
volatile
set search_path = ''
set timezone = 'UTC'
as $$
  select p_expires_at > clock_timestamp()
$$;

-- Locks the clip `p_clip_id`, then returns whether it is live (clip_is_live) with the lock held,
-- so a write that waited on another past the expiry is refused, whatever the other did to the
-- row; false when it is gone too. Every write to a clip that exists takes it first, treating an
-- expired clip as gone, as every read does; only a deletion may still take one.
create function copypaste.lock_live_clip(p_clip_id uuid)
returns boolean
language plpgsql
volatile
set search_path = ''
set timezone = 'UTC'
as $$
declare
  until timestamptz;
begin
  select expires_at into until from copypaste.clips where id = p_clip_id for update;
  return found and copypaste.clip_is_live(until);
end;
$$;

-- Gives the clip `p_clip_id` the slots `p_slots` under its key `p_key_id`: a JSON array of
-- {"slot_id", "kind", "salt", "kdf_iterations", "wrapped_root", "sealed_secret"}, a whole set as
-- a device sends one. Raises 22023 for anything but an array of at least one slot, at most one of
-- them a passphrase's and MAX_LINK_SLOTS links: an encrypted clip opens through one. A slot
-- the table's checks refuse raises theirs (23514; 22P02 for a slot id that isn't a UUID; 23505
-- for one the clip has).
create function copypaste.insert_key_slots(p_clip_id uuid, p_key_id text, p_slots jsonb)
returns void
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Makes the clip `p_slug`, keeping the request `p_idempotency_key` (null: none named) with it.
-- An encrypted clip comes with its key id, `p_write_proof_hash` and `p_key_slots`, its slots
-- (insert_key_slots, which raises 22023 for none), and its entry key pair (`p_entry_key`,
-- {"public_key", "private_key"}, the private key wrapped by its content key); an unencrypted
-- one with none of them. Raises 22023 for slots without a write proof. Returns the clip as made
-- (its row, no files, slots nor updates), or null when the name holds a clip already.
create function copypaste.create_clip(
  p_slug text,
  p_content text,
  p_crdt_state text,
  p_crdt_snapshot text,
  p_last_save_id uuid,
  p_encrypted boolean,
  p_key_id text,
  p_write_proof_hash text,
  p_key_slots jsonb,
  p_burn_after_read boolean,
  p_owner_token_hash text,
  p_expires_at timestamptz,
  p_idempotency_key uuid default null,
  p_kept_days int default null,
  p_entry_key jsonb default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  made copypaste.clips;
begin
  if p_write_proof_hash is null and p_key_slots is not null then
    raise exception 'Only an encrypted clip, with a write proof, has slots' using errcode = '22023';
  end if;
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

-- What update_clip_at_version may change: every other column is the database's to move, and the
-- key's (encrypted, key_id, write_proof_hash and the entry key pair) rekey_clip_as_authorized's
-- alone, beside its slots.
create function copypaste.clip_change_columns()
returns text[]
language sql
immutable
set search_path = ''
set timezone = 'UTC'
as $$
  select array[
    'content', 'crdt_state', 'crdt_snapshot', 'last_save_id', 'snapshot_version',
    'burn_after_read', 'burn_version', 'expires_at', 'expiry_version', 'kept_days'
  ]
$$;

-- Applies `p_change` (columns of clip_change_columns by name; any other is refused, SQLSTATE
-- 22023) to the clip only if it is still at `p_version`, moving it to the next version, and keeps
-- the request `p_idempotency_key` (null: none named) with it as the write `p_kind` says it is: a
-- save, a change of the expiry or a rekey (any other is refused, SQLSTATE 22023). A column left
-- out keeps its value, read neither from TOAST nor written again. Returns the clip as changed, without its text
-- (clip_meta), or null when it is gone, expired (lock_live_clip) or at another version.
create function copypaste.update_clip_at_version(
  p_clip_id uuid,
  p_version int,
  p_change jsonb,
  p_idempotency_key uuid default null,
  p_kind text default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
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
  if p_idempotency_key is not null
    and coalesce(p_kind <> all (array['save', 'change_expiry', 'rekey']), true) then
    raise exception 'update_clip_at_version keeps no request of the kind %', p_kind
      using errcode = '22023';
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

-- Appends `p_update`, the save `p_save_id`, to the clip's text, if the clip is still as the API
-- authorized the save against it (`p_burn_after_read`) and under the key the update was sealed
-- with (`p_key_id`, null for an unencrypted clip). `p_after` is the version whose text the device
-- held; the result brings the updates saved since. Nothing is stored over a version older than the
-- last write of the whole state (a fold, which may have deleted text the update still holds) or
-- newer than the clip's: that is refused as 'behind', with find_clip_catch_up, for the device to
-- catch up from and send again. `p_beside`, the save of this tab's that was in flight when this
-- one was taken over the same version, counts as merged when it alone wrote since and stored a
-- state (one without regrew the text from its own seed, which no update fits): the rule whole
-- saves follow in the API (`isBasedOn`; both tested on `@copypaste/protocol`'s
-- beside-save-cases.ts). Refused as 'full' past `p_max_updates` updates or `p_max_bytes`
-- together. An update that merges the clip's entries names them (`p_entries_through`, the last
-- one's seq, and `p_entries_count`, how many it holds up to it), and takes them from the clip as
-- it is stored (take_clip_entries): refused as 'entriesChanged', storing nothing, once another
-- merge took any of them. Never reads the text.
-- Returns {"status": "ok", "clip": <clip_meta with `clip_files`>,
-- "missed": [{"seq", "crdt_update"}], "log": {"updates", "bytes"}},
-- {"status": "behind", "clip": <find_clip_catch_up>}, or
-- {"status": "gone" (no clip, or expired: lock_live_clip) | "changed" | "encryption" | "full" |
-- "entriesChanged"}.
create function copypaste.append_clip_update_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_after int,
  p_update text,
  p_max_updates int,
  p_max_bytes int,
  p_save_id uuid default null,
  p_beside uuid default null,
  p_entries_through bigint default null,
  p_entries_count int default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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
    return jsonb_build_object('status', 'behind', 'clip', copypaste.find_clip_catch_up(p_clip_id));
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
end;
$$;

-- ---------- keys ----------

-- Adds the slot `p_slot` ({"slot_id", "kind", "salt", "kdf_iterations", "wrapped_root",
-- "sealed_secret"}) to the clip, if it is still as the API authorized it (`p_burn_after_read`),
-- encrypted under the key the slot wraps (`p_expect_key_id`), and has room for it: one
-- passphrase slot and MAX_LINK_SLOTS link slots (insert_key_slots, raising what it raises for a
-- malformed slot). Moves the clip's version on, as a load shows its slots, and keeps the request
-- `p_idempotency_key` with that version.
-- Returns {"status": "ok", "clip": <clip_meta>}, or
-- {"status": "gone" (no clip, or expired: lock_live_clip) | "changed" | "replayed" (the clip
-- holds the record of `p_idempotency_key`: a copy of this request committed first) | "encryption" |
-- "slotTaken" (the clip has a slot of that id, which another request added) | "full"}.
create function copypaste.add_key_slot_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_expect_key_id text,
  p_slot jsonb,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Gives the clip a new key, or none, its text sealed again under it: the one write that changes
-- a clip's key, turns encryption on or turns it off. `p_new_key_id` and
-- `p_write_proof_hash` name the new key (both null: encryption off), `p_key_slots` its slots
-- (insert_key_slots), `p_file_keys` each live file's key wrapped under it
-- ({"<file id>": <wrapped key>}), and `p_change` the whole text as a save writes it ("content",
-- "crdt_state", "crdt_snapshot" and "last_save_id", each one), which folds every update sealed
-- under the old key. Applies only while the clip is as the API authorized it
-- (`p_burn_after_read`), under the key that was checked (`p_expect_key_id`, null for an
-- unencrypted clip), at `p_version`, with exactly the slots `p_expect_slot_ids` names (the ones
-- its new slots were decided from: none for an unencrypted clip), and, for a new key,
-- `p_file_keys` names exactly its live files (clip_file_is_live), pending ones included. Deletes
-- its file rows no longer live, which no key wraps again, as the cleanup does (their objects
-- queued by clip_files_queue_removed_object), and its old slots; gives the clip `p_links` in place
-- of its links (dropped here, as clips_drop_links does as its key changes), each {"link_id",
-- "kind", "token_hash", "secret", "read_slot"} as add_clip_link_as_authorized takes one, of the
-- same kinds as the links it replaces: no link outlives a key, and every link shared before
-- stops working; gives a new key its entry key pair (`p_entry_key`, as create_clip takes one),
-- and no key none; moves the version on once (update_clip_at_version), keeping the request
-- `p_idempotency_key` with it. Refused while the clip holds entries, which its devices merge or
-- drop first: one sealed to the old key's entry key would open under no key after. Encryption
-- turned on or off with live files is refused by clips_encryption_changes_without_files (PT409,
-- 'filesBlockEncryption'). Raises 22023 for a `p_change` without each text column or with
-- another, a key id without its write proof's hash or the other way round, slots, file keys or
-- an entry key with no key, and (clips_write_proof_moves_with_key) a new write proof under the
-- clip's key id; what insert_key_slots raises for its slots; 22P02 for a file key named by anything but a UUID;
-- what clip_links' checks raise for a link not in the new key's form.
-- Returns {"status": "ok", "clip": <clip_meta>}, or
-- {"status": "gone" (no clip, or expired: lock_live_clip) | "changed" | "encryption" |
-- "slotsChanged" (the clip has other slots than `p_expect_slot_ids`) | "stale" (at another
-- version) | "linksChanged" (`p_links` replaces other kinds of link than the clip holds) |
-- "filesChanged" (`p_file_keys` names other files than the live ones) | "entriesPending" (it
-- holds entries)}.
create function copypaste.rekey_clip_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_version int,
  p_expect_key_id text,
  p_expect_slot_ids uuid[],
  p_change jsonb,
  p_new_key_id text,
  p_write_proof_hash text,
  p_key_slots jsonb,
  p_file_keys jsonb,
  p_links jsonb,
  p_idempotency_key uuid default null,
  p_entry_key jsonb default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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
    'rekey'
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
set timezone = 'UTC'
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
set timezone = 'UTC'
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

-- Deletes the clip, keeping the request `p_idempotency_key`. Returns {"status": "ok",
-- "announce_on": <channel_subject_of, as the clip was deleted>}, or {"status": "gone" (expired
-- too: the cleanup deletes that) | "changed" (its burn-after-read, or its key `p_key_id` the
-- request was authorized under, null for an unencrypted clip, is no longer so)}.
create function copypaste.delete_clip_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_delete_after timestamptz,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Deletes a burn-after-read clip for the one reader who opens it; a clip whose burn-after-read was
-- turned off meanwhile is returned and kept, with no request recorded. Returns the clip as it was
-- deleted, read under the row lock, so a save that committed after the reader's earlier read is
-- what they get: its row but its creator's token, its write proof's hash, its last save, its
-- snapshot and its entry private key, with a `clip_files` array, a `clip_key_slots` one the
-- reader opens it through (clip_key_slots_of), a `clip_updates` one (clip_updates_of) and how
-- many entries it held unmerged (`pending_entries`), and once burned, when its files go
-- (`files_deleted_after`). Returns null if the clip was already gone; refuses one expired as
-- 'notFound' (PT409). Queues the file objects like delete_clip, and keeps that result for
-- `p_idempotency_key` until `p_delete_after`. If burn-after-read was turned off meanwhile, the
-- clip is returned and kept; the caller tells by its `burn_after_read`. The burn is conditional
-- on the key the reader checked its passphrase against (`p_expect_key_id`, null for an
-- unencrypted clip): once the clip's key changed since, it is refused as 'encryption' (PT409),
-- deleting nothing.
create function copypaste.burn_on_reveal(
  p_clip_id uuid,
  p_expect_key_id text,
  p_delete_after timestamptz,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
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
  burned := to_jsonb(clip) - 'owner_token_hash' - 'write_proof_hash' - 'last_save_id'
    - 'crdt_snapshot' - 'entry_private_key'
    || jsonb_build_object(
      'clip_files', copypaste.clip_files_of(p_clip_id),
      'clip_key_slots', copypaste.clip_key_slots_of(p_clip_id),
      'clip_links', copypaste.clip_links_of(p_clip_id),
      'clip_updates', copypaste.clip_updates_of(p_clip_id),
      'pending_entries', (select count(*) from copypaste.clip_entries where clip_id = p_clip_id)
    );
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

-- Gives the clip `p_clip_id` the link `p_link`, {"link_id", "kind", "token_hash", "secret",
-- "read_slot", "entry_key_mac"} (the id its device chose, which its sealed secret is bound to; a
-- read-only link's read slot on an encrypted clip, else null:
-- clip_links_read_slot_iff_encrypted_read; a write-only link's code of the clip's entry public
-- key on an encrypted clip, else null), under the clip key `p_key_id` the request was
-- authorized against (null: unencrypted), in place of its link
-- `p_replaces` when one is named: a link of the same kind, which the new one takes the place of in
-- the order given (`seq`), in the same transaction. Statuses:
-- `gone` (no clip, or expired), `changed` (its burn-after-read setting or key moved, or it burns
-- after reading, which holds no link whatever a request was authorized against), `replayed`
-- (a copy of this request already gave the link: with that link's id and the clip's links),
-- `taken` (the clip holds a link of the id the device chose, which another request gave),
-- `missing` (the link it replaces is no longer the clip's, or is of the other kind), `full` (it
-- replaces none, and the clip holds `p_max_links` of that kind, the site's limit, or
-- MAX_CLIP_LINKS_OF_A_KIND, every site's ceiling, whichever is fewer: a link in place of
-- another adds none, even to a clip holding more since the limit was lowered), else `ok` with
-- the new link's id and the clip's links, its version moved on, as every change of what a load of
-- it shows moves it, and the clip as it was before (`announce_on`, channel_subject_of), whose
-- channels its devices are on.
create function copypaste.add_clip_link_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_link jsonb,
  p_max_links int,
  p_replaces uuid default null,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Takes the link `p_link_id` from the clip `p_clip_id`, as authorized against its
-- burn-after-read setting and the clip key `p_key_id` (null: unencrypted). Statuses: `gone` (no
-- clip, or expired), `changed` (the setting or the key moved), else `ok` with the clip's links,
-- whether it held the link (`taken`), and the clip as it was before (`announce_on`,
-- channel_subject_of), whose channels its devices are on: turning off a link already off is
-- done, the clip's version moving on only when it held it.
create function copypaste.remove_clip_link_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_link_id uuid
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- ---------- entries ----------

-- Takes from the clip `p_clip_id` its entries up to `p_through` (a seq), if it still holds
-- exactly `p_count` of them, at least one: the entries a device read and merged, or drops. False,
-- taking none, once another request took any of them. Entries only ever go oldest first, so the
-- count alone says whether those are still the ones read. Its caller holds the clip's lock.
create function copypaste.take_clip_entries(p_clip_id uuid, p_through bigint, p_count int)
returns boolean
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Sends `p_entry` into the clip `p_clip_id` by its write-only link `p_link_id`, as the API
-- authorized it against the clip (`p_burn_after_read`) and the link, while the clip still holds
-- that link, under the key the entry was sealed to (`p_key_id`, null for one sent as written to
-- an unencrypted clip). Moves no version and renews nothing: a link's holder can't keep a clip
-- alive, nor hold back a save of its text. Keeps the request `p_idempotency_key` with the clip.
-- Returns {"status": "ok", "seq", "slug", "announce_on": <channel_subject_of>} (the clip's name
-- and channels, for the API to tell its devices on), or {"status": "gone" (no clip, or expired:
-- lock_live_clip) | "changed" (its burn-after-read setting moved, or it no longer holds the
-- link) | "encryption" (the clip is under another key, or none) | "replayed" (the clip holds the
-- record of an entry sent under `p_idempotency_key`: a copy of this request committed first) |
-- "full" (it holds `p_max_entries` entries, or the entry would take them past `p_max_bytes` as
-- stored)}.
create function copypaste.send_clip_entry_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_link_id uuid,
  p_entry text,
  p_max_entries int,
  p_max_bytes int,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Drops from the clip `p_clip_id` its entries up to `p_through`, unmerged, as authorized against
-- its burn-after-read setting and the clip key `p_key_id` (null: unencrypted), if it still holds
-- exactly the `p_count` its device read (take_clip_entries). Moves no version: no load shows an
-- entry. Statuses: `gone` (no clip, or expired), `changed` (the setting or the key moved),
-- `entriesChanged` (another request took any of them), else `ok` with how many it still holds
-- (`pending_entries`) and the clip as it is (`announce_on`, channel_subject_of), whose channels
-- its devices are on.
create function copypaste.drop_clip_entries_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_through bigint,
  p_count int
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.add_clip_link_as_authorized(uuid, boolean, text, jsonb, int, uuid, uuid),
  copypaste.remove_clip_link_as_authorized(uuid, boolean, text, uuid),
  copypaste.take_clip_entries(uuid, bigint, int),
  copypaste.send_clip_entry_as_authorized(uuid, boolean, text, uuid, text, int, int, uuid),
  copypaste.drop_clip_entries_as_authorized(uuid, boolean, text, bigint, int),
  copypaste.clip_is_live(timestamptz),
  copypaste.lock_live_clip(uuid),
  copypaste.insert_key_slots(uuid, text, jsonb),
  copypaste.create_clip(
    text, text, text, text, uuid, boolean, text, text, jsonb, boolean, text, timestamptz, uuid, int,
    jsonb
  ),
  copypaste.clip_change_columns(),
  copypaste.update_clip_at_version(uuid, int, jsonb, uuid, text),
  copypaste.append_clip_update_as_authorized(
    uuid, boolean, text, int, text, int, int, uuid, uuid, bigint, int
  ),
  copypaste.add_key_slot_as_authorized(uuid, boolean, text, jsonb, uuid),
  copypaste.rekey_clip_as_authorized(
    uuid, boolean, int, text, uuid[], jsonb, text, text, jsonb, jsonb, jsonb, uuid, jsonb
  ),
  copypaste.delete_clip(uuid, timestamptz),
  copypaste.delete_expired_clip(uuid),
  copypaste.delete_clip_as_authorized(uuid, boolean, text, timestamptz, uuid),
  copypaste.burn_on_reveal(uuid, text, timestamptz, uuid)
from public, anon, authenticated;

grant execute on function
  copypaste.add_clip_link_as_authorized(uuid, boolean, text, jsonb, int, uuid, uuid),
  copypaste.remove_clip_link_as_authorized(uuid, boolean, text, uuid),
  copypaste.take_clip_entries(uuid, bigint, int),
  copypaste.send_clip_entry_as_authorized(uuid, boolean, text, uuid, text, int, int, uuid),
  copypaste.drop_clip_entries_as_authorized(uuid, boolean, text, bigint, int),
  copypaste.clip_is_live(timestamptz),
  copypaste.lock_live_clip(uuid),
  copypaste.insert_key_slots(uuid, text, jsonb),
  copypaste.create_clip(
    text, text, text, text, uuid, boolean, text, text, jsonb, boolean, text, timestamptz, uuid, int,
    jsonb
  ),
  copypaste.clip_change_columns(),
  copypaste.update_clip_at_version(uuid, int, jsonb, uuid, text),
  copypaste.append_clip_update_as_authorized(
    uuid, boolean, text, int, text, int, int, uuid, uuid, bigint, int
  ),
  copypaste.add_key_slot_as_authorized(uuid, boolean, text, jsonb, uuid),
  copypaste.rekey_clip_as_authorized(
    uuid, boolean, int, text, uuid[], jsonb, text, text, jsonb, jsonb, jsonb, uuid, jsonb
  ),
  copypaste.delete_clip(uuid, timestamptz),
  copypaste.delete_expired_clip(uuid),
  copypaste.delete_clip_as_authorized(uuid, boolean, text, timestamptz, uuid),
  copypaste.burn_on_reveal(uuid, text, timestamptz, uuid)
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
