-- migrate:up
-- Clients join `clip-<hash>` channels with `private: true`, which Realtime admits only as these
-- policies allow. The API issues each client a short-lived JWT, to whoever may sync the clip live:
-- anyone with the link on a normal clip or a name with no clip yet (a token that stays valid if a
-- burn-after-read clip then takes the name, so neither the server nor the devices send such a
-- clip's text there). Its `clip_topic` claim names the channel the devices talk on, and its
-- `clip_events_topic` claim the clip's events channel, which they may only receive on; a token
-- without `clip_topic` admits that one alone (a null claim matches no topic here). A
-- `clip_watch_topic` claim names a clip's channel its holder may only watch, a read-only link's:
-- hear its broadcasts, never its presence, and send nothing. Only the
-- server sends there (the service role, through Realtime's REST API), so no device can forge a
-- save, a change or a deletion. Realtime checks these once per join, not per message, which is
-- why the server's messages need a channel of their own. "Allow public access" in Realtime
-- Settings is off, so channels can't be joined without them. Supabase enables RLS on
-- realtime.messages.
--
-- The token's role is `copypaste_live_sync` (`LIVE_SYNC_ROLE`), which may do nothing but this, so
-- a token anyone can get never passes a host's own `to authenticated` policies (Storage's among
-- them) in a project it shares. Realtime takes on the token's role, so the role it logs in as
-- must be able to: on Supabase's platform, one that may take on `authenticated` (a reserved role
-- no migration may change), so `authenticated` may take this role on, without inheriting its
-- rights or its policies.
do $$
begin
  if not exists (select from pg_roles where rolname = 'copypaste_live_sync') then
    create role copypaste_live_sync nologin;
  end if;
end
$$;
grant copypaste_live_sync to authenticated with inherit false;

grant usage on schema realtime to copypaste_live_sync;
grant select, insert on realtime.messages to copypaste_live_sync;

create policy "clip channel members can receive"
  on realtime.messages
  for select
  to copypaste_live_sync
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and (select realtime.topic()) in (
      (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'clip_topic'),
      (select
        nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'clip_events_topic')
    )
    or realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) =
      (select
        nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'clip_watch_topic')
  );

create policy "clip channel members can send"
  on realtime.messages
  for insert
  to copypaste_live_sync
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and (select realtime.topic()) =
      (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'clip_topic')
  );

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration (packages/db/AGENTS.md).
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
