-- migrate:up
-- Reclaiming what expired: clips, abandoned uploads, kept requests, and file objects, which the
-- API's cleanup deletes from file storage outside any transaction, claiming each first.

-- Deletes up to `p_limit` expired clips, every file row no longer live and every kept request
-- past its time; returns how many clips it deleted, not the file rows nor the requests. File rows
-- go as uploads past their deadline (their upload and copies were queued when made) and files
-- past their expiry (the row's deletion queues its object). The default is the batch both pg_cron
-- and the API's daily cleanup run.
create function copypaste.reclaim_expired(p_limit int default 5000)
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
  return deleted;
end;
$$;

-- Claims up to `p_limit` queued objects whose deletion is due, oldest first, for the caller to
-- delete from storage and then forget (forget_storage_objects). One claimed before is claimed
-- again: a cleanup that failed to delete it left it queued. Passes over a row another
-- transaction holds (a confirm lifting its tombstone, a deletion queueing it again) rather than
-- wait for it. Returns the claimed objects' paths.
create function copypaste.claim_due_storage_objects(p_limit int)
returns text[]
language sql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Forgets queued objects once file storage has deleted them: a body of paths, where a filter in
-- the REST API's URL held a few dozen. Passes over a row another transaction holds (a deletion
-- queueing it again) rather than wait for it, which could deadlock: it stays queued, and the next
-- run deletes its object again, which is harmless. Returns how many it forgot.
create function copypaste.forget_storage_objects(p_paths text[])
returns int
language sql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Puts off queued objects file storage couldn't delete until `p_delay_seconds` from now, never
-- sooner than they were due: behind the due ones a run claims next, so one that keeps failing
-- never holds up the queue. Passes over a row another transaction holds, as
-- forget_storage_objects does. Returns how many it put off.
create function copypaste.postpone_storage_objects(p_paths text[], p_delay_seconds int)
returns int
language sql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- How many queued objects are due for deletion: what a cleanup run left, which it logs.
create function copypaste.count_due_storage_objects()
returns int
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select count(*)::int from copypaste.storage_gc where delete_after <= now()
$$;

-- The database's size, which the API's daily cleanup logs, warning as it nears the plan's limit:
-- past Supabase Free's 500 MB the project turns read-only, and every save fails.
create function copypaste.database_size_bytes()
returns bigint
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select pg_database_size(current_database())
$$;

-- ---------- schedule ----------

-- A request that finds an expired clip deletes it; this reclaims the rest every five minutes and
-- queues their files, which the API's daily cleanup then deletes from file storage.
-- pg_cron where the server runs it for this database, as on Supabase; elsewhere 0000's stand-in
-- records the job.
do $$
begin
  if coalesce((select setting from pg_settings where name = 'cron.database_name'), '')
      = current_database() then
    create extension if not exists pg_cron;
  end if;
end
$$;
select cron.schedule(
  'copypaste-reclaim-expired',
  '*/5 * * * *',
  $$select copypaste.reclaim_expired()$$
);

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.reclaim_expired(int),
  copypaste.claim_due_storage_objects(int),
  copypaste.forget_storage_objects(text[]),
  copypaste.postpone_storage_objects(text[], int),
  copypaste.count_due_storage_objects(),
  copypaste.database_size_bytes()
from public, anon, authenticated;

grant execute on function
  copypaste.reclaim_expired(int),
  copypaste.claim_due_storage_objects(int),
  copypaste.forget_storage_objects(text[]),
  copypaste.postpone_storage_objects(text[], int),
  copypaste.count_due_storage_objects(),
  copypaste.database_size_bytes()
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
