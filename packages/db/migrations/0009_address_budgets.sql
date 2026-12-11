-- migrate:up
-- What one client address may store in a day, and a database too full for new clips: each write
-- that stores text, a file's row or an upload spends its bytes from the budget of the address
-- the API read the request from (docs/architecture/security.md), before it stores them, and a
-- clip is no longer made once the database is as large as it may get. Each function that takes
-- an address is the one before it with the address and its day's budget added, both null by
-- default: a request without one spends from no budget. Each function that sends a clip
-- spends what it returns first the same way, from the address's day of reads and the whole site's
-- (`p_reads`).

-- What each address spent on each day (UTC) of each kind: 'files', the sizes of the uploads it
-- registered; 'clips', the bytes its writes added to what clips store in the database; 'rewrites',
-- the bytes its saves of a clip's whole text wrote, larger or not; 'reads', the bytes of clips'
-- text it was sent. `subject` is a hash of the day and the address's network
-- (address_budget_subject), so no address is stored as it is; a row names no clip. reclaim_expired
-- deletes the days gone by.
create table copypaste.address_budgets (
  day date not null,
  subject bytea not null,
  kind text not null,
  spent bigint not null,
  constraint address_budgets_pkey primary key (day, subject, kind),
  constraint address_budgets_kind_check check (kind in ('files', 'clips', 'rewrites', 'reads')),
  constraint address_budgets_spent_check check (spent > 0)
);

alter table copypaste.address_budgets enable row level security;

-- Whose budget a request from `p_address` spends on `p_day`: the hash of the day, written
-- YYYY-MM-DD whatever the session's date style, and the address's network, an IPv4 address
-- itself and an IPv6 address's /64, which one subscriber holds whole. Raises 22P02 for text that
-- is no address.
create function copypaste.address_budget_subject(p_address text, p_day date)
returns bytea
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select sha256(convert_to(
    to_char(p_day, 'YYYY-MM-DD') || ' ' || case
      when family(p_address::inet) = 6 then host(network(set_masklen(p_address::inet, 64)))
      else host(p_address::inet)
    end,
    'UTF8'
  ))
$$;

-- Spends `p_amount` bytes of the kind `p_kind` from today's budget of `p_address`, and refuses
-- (PT409, 'addressReadsSpent' for 'reads', else 'addressBudgetSpent'), undoing the spend with
-- whatever its transaction wrote, once the address spent more than `p_limit` today. Does nothing
-- for no address (null: the host reads none), no limit (null: the host holds no address to this
-- kind) or nothing to spend (zero or less: a write that leaves its clip no larger). Two spends of
-- one address wait for each other on its row, so both can't pass the limit; a write spends after it took its clip's lock, and takes no lock after but
-- another kind's of the same address, files, clips, rewrites, then reads, so no two wait for each
-- other.
create function copypaste.spend_address_budget(
  p_address text,
  p_kind text,
  p_amount bigint,
  p_limit bigint
) returns void
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  total bigint;
begin
  if p_address is null or p_limit is null or p_amount <= 0 then
    return;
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
end;
$$;

-- What a change (`p_change`, as update_clip_at_version takes one) adds to what the clip at
-- `p_version` stores, in bytes: its new text, state and snapshot over the stored ones, less the
-- updates it folds, which clips_drop_folded_updates deletes with it. Negative for a change that
-- leaves the clip smaller; null when the clip is gone or at another version. Reads no stored
-- text: a length comes from the value's header.
create function copypaste.clip_change_growth(p_clip_id uuid, p_version int, p_change jsonb)
returns bigint
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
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

-- What a change (`p_change`, as update_clip_at_version takes one) writes of a clip's text, state
-- and snapshot, in bytes, whatever they replace: each save leaves the version before it on the disk
-- until a vacuum, so a clip saved again and again at one size still fills it. 0 for a change of
-- settings alone.
create function copypaste.clip_change_written(p_change jsonb)
returns bigint
language sql
immutable
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(octet_length(p_change ->> 'content'), 0)::bigint
    + coalesce(octet_length(p_change ->> 'crdt_state'), 0)
    + coalesce(octet_length(p_change ->> 'crdt_snapshot'), 0)
$$;

-- Spends what `p_answer`, about to be sent to a requester, takes as it is sent (its JSON text,
-- files' names and escapes among it) from the day of reads of its address and of the whole site,
-- as `p_reads` holds them: {"address", "address_bytes", "site_bytes"} (the last null: no cap on the
-- site's). `p_sent` says what it is, and so when it is refused, undoing the transaction's writes:
-- 'text', a clip's text: past its address's day (PT409, 'addressReadsSpent') or the site's
-- ('siteReadsSpent'), so a refused read renews no clip and burns none; 'row', a clip without its
-- text, which every save and deletion reads: past four times its address's day alone, so no one
-- else's reads keep a person from saving or deleting; 'replay', a burned clip sent again: never.
-- Does nothing for null (the host reads no address) or for no answer. The site's day is the sum of
-- its addresses', this read's among them, each up to its own day: what one is sent past it, of
-- clips without their text, never closes the site to the rest. Reads of several addresses at once
-- may pass the site's day together, by what they send.
create function copypaste.spend_read_budget(p_reads jsonb, p_answer jsonb, p_sent text)
returns void
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
declare
  day_bytes bigint := (p_reads ->> 'address_bytes')::bigint;
begin
  if p_reads is null or p_answer is null then
    return;
  end if;
  perform copypaste.spend_address_budget(
    p_reads ->> 'address', 'reads', octet_length(p_answer::text),
    -- A replay is counted, against no limit (a null one would count nothing).
    case p_sent when 'text' then day_bytes when 'row' then 4 * day_bytes
      else 9223372036854775807 end
  );
  if p_sent = 'text' and (p_reads ->> 'site_bytes') is not null and (
    select sum(least(spent, day_bytes)) from copypaste.address_budgets
    where day = current_date and kind = 'reads'
  ) > (p_reads ->> 'site_bytes')::bigint then
    raise exception 'This site has sent as much of its clips as it may today'
      using errcode = 'PT409', hint = 'siteReadsSpent';
  end if;
end;
$$;

-- How many times a burned clip was sent again to the reader whose response was lost
-- (find_applied_request).
alter table copypaste.clip_requests add column replays int not null default 0;

-- One function per name: each replaced below is dropped first.
drop function copypaste.find_applied_request(uuid);
drop function copypaste.find_and_renew_clip(text, text[], timestamptz, int);
drop function copypaste.find_and_renew_clip_by_link(text, text[], boolean);
drop function copypaste.find_clip_without_text(text);
drop function copypaste.find_clip_entries(uuid);
drop function copypaste.find_clip_catch_up(uuid);
drop function copypaste.burn_on_reveal(uuid, text, timestamptz, uuid);
drop function copypaste.create_clip(
  text, text, text, text, uuid, boolean, text, text, jsonb, boolean, text, timestamptz, uuid, int,
  jsonb
);
drop function copypaste.update_clip_at_version(uuid, int, jsonb, uuid, text);
drop function copypaste.append_clip_update_as_authorized(
  uuid, boolean, text, int, text, int, int, uuid, uuid, bigint, int
);
drop function copypaste.send_clip_entry_as_authorized(
  uuid, boolean, text, uuid, text, int, int, uuid
);
drop function copypaste.rekey_clip_as_authorized(
  uuid, boolean, int, text, uuid[], jsonb, text, text, jsonb, jsonb, jsonb, uuid, jsonb
);
drop function copypaste.register_clip_file_as_authorized(
  uuid, boolean, uuid, text, text, text, text, bigint, int, interval, timestamptz, interval, text,
  text, bigint, uuid
);

-- The request an Idempotency-Key named, while its record lasts, read on the database's clock: a
-- function, as every other read and write the server makes, so each database driver reaches it
-- by the same call. Null when no request named the key, or its record expired. A reveal's record
-- holds the clip it burned, which is spent as a read (spend_read_budget): three times whatever was
-- spent before, as the reader whose response was lost has no other copy, and refused past the day
-- after.
create function copypaste.find_applied_request(p_key uuid, p_reads jsonb default null)
returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Loads the clip named `p_slug`, expired or not, and renews it if kept while in use
-- (renew_kept_while_used): a load is a use, but only for a requester proving its key, if it has
-- one (`p_write_proof_hashes`, the hashes of the proofs sent; empty: none sent); one without it
-- can't keep it alive. Returns {"held": false, "clip": ...}, the clip whole (whole_clip); or,
-- when it is still the clip made at `p_created_at` at version `p_version` (nulls: none held),
-- {"held": true, "clip": ...}, the clip being only clip_meta, read without the text.
-- Null if the name is free.
-- What it returns is spent from the day of reads of `p_reads` first (spend_read_budget).
create function copypaste.find_and_renew_clip(
  p_slug text,
  p_write_proof_hashes text[],
  p_created_at timestamptz default null,
  p_version int default null,
  p_reads jsonb default null
) returns jsonb
language plpgsql
volatile
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Loads the live clip a link's token hash names, by its id, never its name, which another clip
-- can take: {"link": {"link_id", "kind", "read_slot", "entry_key_mac"}, "clip": ...}, the clip
-- whole (whole_clip)
-- with `p_with_text`, else without its text (clip_without_text). Renews it if kept while in use
-- (renew_kept_while_used) when the link is of a kind in `p_renewing_kinds` (none: a request that
-- isn't a load). Null when no link has that hash, its clip expired, or the clip no longer holds it
-- when read (turned off, or dropped with a key change, meanwhile): a request racing that write
-- may still have renewed it once, as the write renews it too.
-- What it returns is spent from the day of reads of `p_reads` first (spend_read_budget).
create function copypaste.find_and_renew_clip_by_link(
  p_token_hash text,
  p_renewing_kinds text[],
  p_with_text boolean,
  p_reads jsonb default null
) returns jsonb
language plpgsql
volatile
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Loads the clip named `p_slug`, expired or not, without its text (clip_without_text). Null if the
-- name is free.
-- What it returns is spent from the day of reads of `p_reads` first (spend_read_budget).
create function copypaste.find_clip_without_text(p_slug text, p_reads jsonb default null)
returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- The entries the clip `p_clip_id` holds unmerged, oldest first, and what opens them:
-- {"entry_key": {"key_id", "public_key", "private_key"} (the clip's key id and that key's entry
-- key pair, the private key wrapped by its content key; null on an unencrypted clip),
-- "entries": [{"seq", "key_id", "entry"}], "links": the clip's links (`clip_links_of`), read
-- with the entries: a device opens an encrypted clip's entry only as one a link the clip holds
-- sent it}. Null for no clip.
-- What it returns is spent from the day of reads of `p_reads` first (spend_read_budget).
create function copypaste.find_clip_entries(p_clip_id uuid, p_reads jsonb default null)
returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- What a text save refused for being behind the clip catches up from: clip_meta with
-- its `crdt_snapshot` and `clip_updates`. Null if the clip is gone.
-- What it returns is spent from the day of reads of `p_reads` first (spend_read_budget).
create function copypaste.find_clip_catch_up(p_clip_id uuid, p_reads jsonb default null)
returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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
-- The clip is spent from the day of reads of `p_reads` first (spend_read_budget): past it, the
-- clip stays, unread.
create function copypaste.burn_on_reveal(
  p_clip_id uuid,
  p_expect_key_id text,
  p_delete_after timestamptz,
  p_idempotency_key uuid default null,
  p_reads jsonb default null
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

-- Makes the clip `p_slug`, keeping the request `p_idempotency_key` (null: none named) with it.
-- An encrypted clip comes with its key id, `p_write_proof_hash` and `p_key_slots`, its slots
-- (insert_key_slots, which raises 22023 for none), and its entry key pair (`p_entry_key`,
-- {"public_key", "private_key"}, the private key wrapped by its content key); an unencrypted
-- one with none of them. Raises 22023 for slots without a write proof. Returns the clip as made
-- (its row, no files, slots nor updates), or null when the name holds a clip already. A name
-- free in a database of `p_max_database_bytes` or more (database_size_bytes; null: any size) is
-- refused (PT409, 'siteFull'). What the clip stores, and 1024 bytes for its row
-- (`CLIP_ROW_BYTES` in @copypaste/core), is spent from the budget of `p_address`
-- (spend_address_budget, which refuses it past `p_address_bytes`) before it is made: kept spent
-- when another request takes the name in between.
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
  p_entry_key jsonb default null,
  p_max_database_bytes bigint default null,
  p_address text default null,
  p_address_bytes bigint default null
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

-- Applies `p_change` (columns of clip_change_columns by name; any other is refused, SQLSTATE
-- 22023) to the clip only if it is still at `p_version`, moving it to the next version, and keeps
-- the request `p_idempotency_key` (null: none named) with it as the write `p_kind` says it is: a
-- save, a change of the expiry or a rekey (any other is refused, SQLSTATE 22023). A column left
-- out keeps its value, read neither from TOAST nor written again. Returns the clip as changed,
-- without its text (clip_meta), or null when it is gone, expired (lock_live_clip) or at another
-- version. What the change adds to what the clip stores (clip_change_growth), and what it writes
-- of it (clip_change_written, up to `p_address_rewrite_bytes` a day), are spent from the budgets of
-- `p_address` (spend_address_budget) before anything is written.
create function copypaste.update_clip_at_version(
  p_clip_id uuid,
  p_version int,
  p_change jsonb,
  p_idempotency_key uuid default null,
  p_kind text default null,
  p_address text default null,
  p_address_bytes bigint default null,
  p_address_rewrite_bytes bigint default null
) returns jsonb
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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
-- merge took any of them. Never reads the text. The update's bytes are spent from the budget of
-- `p_address` (spend_address_budget) before it is stored; what it returns,
-- the updates others saved since among it, from the day of reads of `p_reads`
-- (spend_read_budget), which undoes the append when it refuses.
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
  p_entries_count int default null,
  p_address text default null,
  p_address_bytes bigint default null,
  p_reads jsonb default null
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
-- stored)}. The entry's bytes are spent from the budget of `p_address` (spend_address_budget)
-- before it is stored.
create function copypaste.send_clip_entry_as_authorized(
  p_clip_id uuid,
  p_burn_after_read boolean,
  p_key_id text,
  p_link_id uuid,
  p_entry text,
  p_max_entries int,
  p_max_bytes int,
  p_idempotency_key uuid default null,
  p_address text default null,
  p_address_bytes bigint default null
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
-- clip's key id; what insert_key_slots raises for its slots; 22P02 for a file key named by
-- anything but a UUID; what clip_links' checks raise for a link not in the new key's form.
-- What its text adds to what the clip stores, and what it writes, are spent from the budgets of
-- `p_address` (update_clip_at_version), which undoes the whole rekey when it refuses.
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
  p_entry_key jsonb default null,
  p_address text default null,
  p_address_bytes bigint default null,
  p_address_rewrite_bytes bigint default null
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

-- Registers an upload, to be confirmed by `p_confirm_by`, if the clip is still as the API
-- authorized it (`p_burn_after_read`), has room for it (`p_max_files` live files), the site has
-- room for it (`file_storage_bytes`, and this one, within `p_max_stored_bytes`; null: whatever
-- it holds), `p_key_id` is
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
-- under a lock every registration held to one takes, so two clips' can't both pass it. A
-- file it registers spends, from the budgets of `p_address` (spend_address_budget), its size of
-- the 'files' one (`p_address_bytes`), and of the 'clips' one (`p_address_row_bytes`) its name
-- and type with 1024 bytes for its rows, which the database stores whether or not a byte is
-- uploaded.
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
  p_max_stored_bytes bigint default null,
  p_idempotency_key uuid default null,
  p_address text default null,
  p_address_bytes bigint default null,
  p_address_row_bytes bigint default null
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
  if p_max_stored_bytes is not null then
    -- Taken after the clip's lock, as nothing takes them the other way round; held to commit.
    perform pg_advisory_xact_lock(hashtext('copypaste.file_storage'));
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

-- Deletes up to `p_limit` expired clips, every file row no longer live, every kept request
-- past its time and every address's budget of a day gone by; returns how many clips it deleted,
-- not the file rows, the requests nor the budgets. File rows go as uploads past their deadline
-- (their upload and copies were queued when made) and files past their expiry (the row's
-- deletion queues its object). The default is the batch both pg_cron and the API's daily cleanup
-- run.
create or replace function copypaste.reclaim_expired(p_limit int default 5000)
returns int
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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
  return deleted;
end;
$$;

revoke execute on function
  copypaste.address_budget_subject(text, date),
  copypaste.spend_address_budget(text, text, bigint, bigint),
  copypaste.clip_change_growth(uuid, int, jsonb),
  copypaste.clip_change_written(jsonb),
  copypaste.spend_read_budget(jsonb, jsonb, text),
  copypaste.find_applied_request(uuid, jsonb),
  copypaste.find_and_renew_clip(text, text[], timestamptz, int, jsonb),
  copypaste.find_and_renew_clip_by_link(text, text[], boolean, jsonb),
  copypaste.find_clip_without_text(text, jsonb),
  copypaste.find_clip_entries(uuid, jsonb),
  copypaste.find_clip_catch_up(uuid, jsonb),
  copypaste.burn_on_reveal(uuid, text, timestamptz, uuid, jsonb),
  copypaste.create_clip(
    text, text, text, text, uuid, boolean, text, text, jsonb, boolean, text, timestamptz, uuid,
    int, jsonb, bigint, text, bigint
  ),
  copypaste.update_clip_at_version(uuid, int, jsonb, uuid, text, text, bigint, bigint),
  copypaste.append_clip_update_as_authorized(
    uuid, boolean, text, int, text, int, int, uuid, uuid, bigint, int, text, bigint, jsonb
  ),
  copypaste.send_clip_entry_as_authorized(
    uuid, boolean, text, uuid, text, int, int, uuid, text, bigint
  ),
  copypaste.rekey_clip_as_authorized(
    uuid, boolean, int, text, uuid[], jsonb, text, text, jsonb, jsonb, jsonb, uuid, jsonb, text,
    bigint, bigint
  ),
  copypaste.register_clip_file_as_authorized(
    uuid, boolean, uuid, text, text, text, text, bigint, int, interval, timestamptz, interval,
    text, text, bigint, uuid, text, bigint, bigint
  )
from public, anon, authenticated;

grant execute on function
  copypaste.address_budget_subject(text, date),
  copypaste.spend_address_budget(text, text, bigint, bigint),
  copypaste.clip_change_growth(uuid, int, jsonb),
  copypaste.clip_change_written(jsonb),
  copypaste.spend_read_budget(jsonb, jsonb, text),
  copypaste.find_applied_request(uuid, jsonb),
  copypaste.find_and_renew_clip(text, text[], timestamptz, int, jsonb),
  copypaste.find_and_renew_clip_by_link(text, text[], boolean, jsonb),
  copypaste.find_clip_without_text(text, jsonb),
  copypaste.find_clip_entries(uuid, jsonb),
  copypaste.find_clip_catch_up(uuid, jsonb),
  copypaste.burn_on_reveal(uuid, text, timestamptz, uuid, jsonb),
  copypaste.create_clip(
    text, text, text, text, uuid, boolean, text, text, jsonb, boolean, text, timestamptz, uuid,
    int, jsonb, bigint, text, bigint
  ),
  copypaste.update_clip_at_version(uuid, int, jsonb, uuid, text, text, bigint, bigint),
  copypaste.append_clip_update_as_authorized(
    uuid, boolean, text, int, text, int, int, uuid, uuid, bigint, int, text, bigint, jsonb
  ),
  copypaste.send_clip_entry_as_authorized(
    uuid, boolean, text, uuid, text, int, int, uuid, text, bigint
  ),
  copypaste.rekey_clip_as_authorized(
    uuid, boolean, int, text, uuid[], jsonb, text, text, jsonb, jsonb, jsonb, uuid, jsonb, text,
    bigint, bigint
  ),
  copypaste.register_clip_file_as_authorized(
    uuid, boolean, uuid, text, text, text, text, bigint, int, interval, timestamptz, interval,
    text, text, bigint, uuid, text, bigint, bigint
  )
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
