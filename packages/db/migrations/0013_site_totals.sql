-- migrate:up
-- Keeps the two totals the site's limits are checked against as it goes, rather than summing a
-- row per address or per file on every request: what the site sent today (SITE_DAILY_READS_MB),
-- checked on every load, and what its files take in the store (FILE_STORAGE_LIMIT_MB), checked on
-- every registration under a lock all of them share. Each sum grew with the site.

-- ---------- what the site sent today ----------

-- What every address together was sent on `day`, in 16 rows an address's reads are added to by
-- its own (`site_reads_shard`), so loads from different addresses seldom wait on one row.
create table copypaste.site_reads (
  day date not null,
  shard smallint not null,
  bytes bigint not null,
  constraint site_reads_pkey primary key (day, shard),
  constraint site_reads_shard_check check (shard between 0 and 15),
  constraint site_reads_bytes_check check (bytes >= 0)
);

alter table copypaste.site_reads enable row level security;

-- The row of `site_reads` the reads of `p_address` are added to on `p_day`: picked by its budget's
-- subject (address_budget_subject), so the same for every request it makes that day, and a request,
-- which reads for one address, locks one. Raises 22P02 for text that is no address.
create function copypaste.site_reads_shard(p_address text, p_day date)
returns smallint
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select (get_byte(copypaste.address_budget_subject(p_address, p_day), 0) & 15)::smallint
$$;

-- Its result changes from nothing to what was spent: dropped, as a function's result type can't.
drop function copypaste.spend_address_budget(text, text, bigint, bigint);

-- Spends `p_amount` of the address's `p_kind` for the day, refusing past `p_limit` (raising
-- addressBudgetSpent, or addressReadsSpent for reads), and returns what it has spent of it today.
-- Null when it records nothing: no address, no limit, or nothing to spend.
create function copypaste.spend_address_budget(
  p_address text, p_kind text, p_amount bigint, p_limit bigint
)
returns bigint
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Spends the bytes of `p_answer` from the reads of the address `p_reads` names (its `address`,
-- its day's `address_bytes`, the site's `site_bytes`), as `p_sent` was sent: `text` holds a clip's
-- text and is held to the address's amount, `row` holds none and is held to four times it, and a
-- `replay` of a reveal is counted against no limit. Each that the address's budget counts adds to
-- what the site sent today as much as keeps the address within its own amount (`site_reads`), and
-- `text` is refused once the site has sent more than `site_bytes` today (siteReadsSpent). Nothing
-- for a null `p_reads` or answer.
create or replace function copypaste.spend_read_budget(p_reads jsonb, p_answer jsonb, p_sent text)
returns void
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- ---------- what the site's files take ----------

-- What the site's files take in the store, as the sum of its rows: each statement that changes
-- `clip_files` or `storage_gc` adds a row of what it changed (`count_file_bytes`,
-- `count_queued_bytes`), and `fold_stored_bytes` replaces the rows by their sum. Writers only add
-- rows, so none waits on another, nor on a fold.
create table copypaste.stored_bytes (
  seq bigint generated always as identity,
  bytes bigint not null,
  constraint stored_bytes_pkey primary key (seq)
);

alter table copypaste.stored_bytes enable row level security;

-- What a statement on `clip_files` changed of the site's stored bytes: each confirmed file counts
-- its `size`; a pending one names no object of its own yet (its upload's tombstone counts it).
-- `old_rows` and `new_rows` are the statement's transition tables, as its trigger names them.
create function copypaste.count_file_bytes()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- What a statement on `storage_gc` changed of the site's stored bytes: each object queued and not
-- yet forgotten counts the most it may hold (`size`).
create function copypaste.count_queued_bytes()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Adds to `stored_bytes` what it lacks of the site's stored bytes as both tables hold them, and
-- returns that. It reads the tables and `stored_bytes` in one statement, on one snapshot, where
-- each write's rows and its count are both there or both not, so it locks no write out; two
-- running at once may both add the same lack, which correct_stored_bytes keeps from happening.
create function copypaste.add_lacking_stored_bytes()
returns bigint
language sql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Adds to `stored_bytes` what it lacks (add_lacking_stored_bytes) and returns that: 0 unless a
-- write bypassed the triggers that count (a restore without them, triggers disabled). Two take
-- turns, so under read committed, as the server runs, the second counts after the first's
-- addition; under repeatable read it would count on its earlier snapshot and add it again.
create function copypaste.correct_stored_bytes()
returns bigint
language sql
set search_path = ''
set timezone = 'UTC'
as $$
  select pg_advisory_xact_lock(hashtext('copypaste.correct_stored_bytes'));
  select copypaste.add_lacking_stored_bytes();
$$;

-- What a truncation of `clip_files` or `storage_gc` removed, which no statement trigger with
-- transition tables sees, taken from `stored_bytes`. Without correct_stored_bytes's lock: the
-- truncation holds its table whole, and a cleanup holding that lock and waiting to read the table
-- would deadlock with it; a correction beside it reads the table after the truncation commits.
create function copypaste.correct_truncated_bytes()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
begin
  perform copypaste.add_lacking_stored_bytes();
  return null;
end;
$$;

-- A trigger with transition tables takes one event, so each table has one per event.
create trigger clip_files_count_inserted
  after insert on copypaste.clip_files
  referencing new table as new_rows
  for each statement execute function copypaste.count_file_bytes();

create trigger clip_files_count_updated
  after update on copypaste.clip_files
  referencing old table as old_rows new table as new_rows
  for each statement execute function copypaste.count_file_bytes();

create trigger clip_files_count_deleted
  after delete on copypaste.clip_files
  referencing old table as old_rows
  for each statement execute function copypaste.count_file_bytes();

create trigger clip_files_correct_truncated
  after truncate on copypaste.clip_files
  for each statement execute function copypaste.correct_truncated_bytes();

create trigger storage_gc_count_inserted
  after insert on copypaste.storage_gc
  referencing new table as new_rows
  for each statement execute function copypaste.count_queued_bytes();

create trigger storage_gc_count_updated
  after update on copypaste.storage_gc
  referencing old table as old_rows new table as new_rows
  for each statement execute function copypaste.count_queued_bytes();

create trigger storage_gc_count_deleted
  after delete on copypaste.storage_gc
  referencing old table as old_rows
  for each statement execute function copypaste.count_queued_bytes();

create trigger storage_gc_correct_truncated
  after truncate on copypaste.storage_gc
  for each statement execute function copypaste.correct_truncated_bytes();

-- What both tables hold now: creating the triggers above locked them against writes until this
-- migration commits.
select copypaste.add_lacking_stored_bytes();

-- Replaces the rows of `stored_bytes`, when there are several, by one of their sum, and returns how
-- many it replaced. It passes over rows another fold holds, so two never wait on each other, and
-- each replaces only rows the other doesn't: neither loses nor counts twice.
create function copypaste.fold_stored_bytes()
returns integer
language sql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- What the site's files take in the store, as `stored_bytes` keeps it: each confirmed file's size,
-- and the most each object queued and not yet forgotten may hold. A write that bypassed the
-- triggers that count is out of it until the next cleanup corrects it (correct_stored_bytes).
create or replace function copypaste.file_storage_bytes()
returns bigint
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(sum(bytes), 0)::bigint from copypaste.stored_bytes
$$;

-- Registers an upload, to be confirmed by `p_confirm_by`, if the clip is still as the API
-- authorized it (`p_burn_after_read`), has room for it (`p_max_files` live files), the site has
-- room for it (`file_storage_bytes`, and this one, within `p_max_stored_bytes`; null: whatever
-- it holds), `p_key_id` is the clip's key id (null for an unencrypted clip) and `p_wrapped_key`
-- is the file's key wrapped under it for an encrypted clip, null for an unencrypted one; queues
-- the object its upload link
-- writes (`p_upload_path`, which a confirmation copies from) for deletion `p_upload_window` past
-- `p_confirm_by` (the longest an upload begun with the link may take to complete,
-- `UPLOAD_LANDS_WITHIN_SECONDS` in @copypaste/core), whatever happens, and keeps the request
-- `p_idempotency_key` with the file's id. Returns 'ok', 'gone' (no clip, or expired:
-- lock_live_clip), 'changed', 'encryption', 'full', or
-- 'replayed' when that request registered a file of this clip still pending, less than
-- `p_link_window` ago (the route's `replayUpload` responds to it until its link runs out), or
-- 'storageFull' when the site has no room. All under the clip's lock, so concurrent requests
-- can't all pass the count, nor two copies of one request both register a file; the site's room
-- under a lock every registration held to one takes, so two clips' can't both pass it, read from
-- `stored_bytes` folded under that lock (fold_stored_bytes). A file it registers spends, from the
-- budgets of `p_address` (spend_address_budget), its size of the 'files' one (`p_address_bytes`),
-- and of the 'clips' one (`p_address_row_bytes`) its name and type with 1024 bytes for its rows,
-- which the database stores whether or not a byte is uploaded.
create or replace function copypaste.register_clip_file_as_authorized(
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

-- Deletes up to `p_limit` expired clips, every file row no longer live, every kept request past
-- its time, and every address's budget and the site's reads of a day gone by, then corrects and
-- folds the site's stored bytes (correct_stored_bytes, fold_stored_bytes); returns how many clips
-- it deleted. The default is the batch both pg_cron and the API's daily cleanup run.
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
  delete from copypaste.site_reads where day < current_date;
  perform copypaste.correct_stored_bytes();
  perform copypaste.fold_stored_bytes();
  return deleted;
end;
$$;

-- ---------- the nightly vacuum and privileges ----------

-- The nightly vacuum names every table of the schema: scheduled again, at its own hour, with both
-- new ones.
select cron.schedule(
  'copypaste-vacuum',
  '32 20 * * *',
  'vacuum (full) copypaste.address_budgets, copypaste.clip_entries, copypaste.clip_files, '
    'copypaste.clip_key_slots, copypaste.clip_links, copypaste.clip_requests, '
    'copypaste.clip_updates, copypaste.clips, copypaste.site_reads, copypaste.storage_gc, '
    'copypaste.stored_bytes'
);

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.site_reads_shard(text, date),
  copypaste.spend_address_budget(text, text, bigint, bigint),
  copypaste.count_file_bytes(),
  copypaste.count_queued_bytes(),
  copypaste.add_lacking_stored_bytes(),
  copypaste.correct_stored_bytes(),
  copypaste.correct_truncated_bytes(),
  copypaste.fold_stored_bytes()
from public, anon, authenticated;

grant execute on function
  copypaste.site_reads_shard(text, date),
  copypaste.spend_address_budget(text, text, bigint, bigint),
  copypaste.count_file_bytes(),
  copypaste.count_queued_bytes(),
  copypaste.add_lacking_stored_bytes(),
  copypaste.correct_stored_bytes(),
  copypaste.correct_truncated_bytes(),
  copypaste.fold_stored_bytes()
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
