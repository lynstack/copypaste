-- migrate:up
-- The parts of Supabase the migrations name, each made only where missing: on a Supabase project
-- this changes nothing; on a Postgres without Supabase (the standalone setup's, and PGlite's in
-- the tests) they stand in for them. They are stand-ins, not Supabase: the roles hold the grants
-- the migrations give, the `realtime.messages` policies apply to a table nothing reads, and
-- `cron.schedule` records a job that never runs (the API's cleanup, called by a scheduler, does
-- that work instead). Each checks before it makes anything, as a Supabase project's `postgres`
-- may not create in its schemas even what would be left as it is.
do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

do $$
begin
  if to_regclass('storage.buckets') is null then
    create schema if not exists storage;
    create table storage.buckets (
      id text primary key,
      name text,
      public boolean,
      file_size_limit bigint
    );
  end if;
  if to_regclass('realtime.messages') is null then
    create schema if not exists realtime;
    create table realtime.messages (id bigserial primary key, topic text, extension text);
    alter table realtime.messages enable row level security;
  end if;
  if to_regprocedure('realtime.topic()') is null then
    create function realtime.topic() returns text language sql stable as $fn$
      select current_setting('realtime.topic', true)
    $fn$;
  end if;
end
$$;

-- pg_cron where the server runs it for this database (0007 creates it, as on Supabase);
-- elsewhere a stand-in records the job, and its `cron` schema keeps pg_cron from being installed
-- in this database later. Read from pg_settings, which leaves out what a role may not read.
do $$
begin
  if coalesce((select setting from pg_settings where name = 'cron.database_name'), '')
      <> current_database() then
    create schema if not exists cron;
    create table if not exists cron.job (name text primary key, schedule text, command text);
    if to_regprocedure('cron.schedule(text, text, text)') is null then
      create function cron.schedule(job_name text, schedule text, command text) returns bigint
      language sql as $fn$
        insert into cron.job values (job_name, schedule, command)
        on conflict (name) do update set schedule = excluded.schedule, command = excluded.command;
        select 1::bigint;
      $fn$;
    end if;
  end if;
end
$$;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration (packages/db/AGENTS.md).
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
