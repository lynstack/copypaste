-- migrate:up
-- Names the lookup of an Idempotency-Key's record for what it writes, as find_and_renew_clip is
-- named: it counts a reveal's replay and spends the read budget. find_applied_request is dropped
-- at once, so a server from before this migration fails on a keyed write and /api/health until
-- the new one is deployed.

drop function copypaste.find_applied_request(uuid, jsonb);

-- The request an Idempotency-Key named, while its record lasts, read on the database's clock: a
-- function, as every other read and write the server makes, so each database driver reaches it
-- by the same call. Null when no request named the key, or its record expired. A reveal's record
-- holds the clip it burned: each read of it counts a replay (clip_requests.replays) and is spent
-- as a read (spend_read_budget), three times whatever was spent before, as the reader whose
-- response was lost has no other copy, and refused past the day after.
create function copypaste.find_and_count_applied_request(p_key uuid, p_reads jsonb default null)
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

revoke execute on function copypaste.find_and_count_applied_request(uuid, jsonb)
from public, anon, authenticated;

grant execute on function copypaste.find_and_count_applied_request(uuid, jsonb) to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
