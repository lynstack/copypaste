-- migrate:up
-- Requests kept by their Idempotency-Key (`clip_requests`): every write that names one keeps it,
-- in its own transaction, so a retry after a lost response gets its response from it instead of
-- being carried out twice.

-- Keeps the request `p_key` (null: none named) that changed the clip `p_clip_id`, moving it to
-- `p_version` (null: deleted it), with what its response needs beyond the clip as it is now, in
-- place of any record of the key before. Held for IDEMPOTENCY_KEY_TTL_HOURS
-- (`@copypaste/core`'s clip-limits.ts), or until `p_expires_at` if sooner; `reclaim_expired`
-- drops it then.
create function copypaste.record_clip_request(
  p_key uuid,
  p_clip_id uuid,
  p_version int,
  p_answer jsonb default null,
  p_expires_at timestamptz default null
) returns void
language plpgsql
set search_path = ''
as $$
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

-- The request an Idempotency-Key named, while its record lasts, read on the database's clock: a
-- function, as every other read and write the server makes, so each database driver reaches it
-- by the same call. Null when no request named the key, or its record expired.
create function copypaste.find_applied_request(p_key uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('clip_id', r.clip_id, 'version', r.version, 'answer', r.answer)
  from copypaste.clip_requests r
  where r.idempotency_key = p_key and r.expires_at > now()
$$;

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.record_clip_request(uuid, uuid, int, jsonb, timestamptz),
  copypaste.find_applied_request(uuid)
from public, anon, authenticated;

grant execute on function
  copypaste.record_clip_request(uuid, uuid, int, jsonb, timestamptz),
  copypaste.find_applied_request(uuid)
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration (packages/db/AGENTS.md).
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
