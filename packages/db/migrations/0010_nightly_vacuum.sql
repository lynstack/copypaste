-- migrate:up
-- Gives the disk space of what clips no longer hold back to the server each night, where pg_cron
-- runs. An expired clip, and each version of a clip a save replaced, leaves its room inside its
-- table's files, which a plain vacuum frees for later rows but seldom returns: without this, a
-- database that grew to its size limit once can refuse new clips (create_clip's 'siteFull') long
-- after its clips are gone.

-- VACUUM runs in no function and beside no other statement, so the job is this one alone. FULL
-- writes each table anew, one at a time, and holds its requests off meanwhile. It names every
-- table of the schema, and none of a host's own: a migration that makes a table schedules the job
-- again under this name with that table added. At 20:32 UTC, between two runs of
-- 'copypaste-reclaim-expired'.
select cron.schedule(
  'copypaste-vacuum',
  '32 20 * * *',
  'vacuum (full) copypaste.address_budgets, copypaste.clip_entries, copypaste.clip_files, '
    'copypaste.clip_key_slots, copypaste.clip_links, copypaste.clip_requests, '
    'copypaste.clip_updates, copypaste.clips, copypaste.storage_gc'
);

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
