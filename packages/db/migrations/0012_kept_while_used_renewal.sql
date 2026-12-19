-- migrate:up
-- A write renews a clip kept while in use by the rule a load does: only once less than
-- kept_while_used_renew_below() of its window is left, so a clip written all day has its expiry,
-- an indexed column, moved at most once a day. Moving it on every write kept each of them from
-- being a heap-only update, so every append wrote each of the clips table's indexes.

-- Whether a clip kept `p_kept_days` while in use, expiring at `p_expires_at`, is due its renewal:
-- less than kept_while_used_renew_below() of its window is left. False for a null expiry or days.
create function copypaste.kept_while_used_is_due(p_expires_at timestamptz, p_kept_days int)
returns boolean
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(
    p_expires_at < now() + copypaste.kept_while_used_renew_below(p_kept_days),
    false
  )
$$;

-- An expiry of null asks to keep the clip while in use for the `kept_days` the write gives, the
-- site's (create_clip, update_clip_at_version): it becomes the window from now. A write that moves
-- the version renews a clip kept so, by its own days, once it is due (kept_while_used_is_due); one
-- that sets a fixed expiry ends keeping it so.
create or replace function copypaste.keep_while_used()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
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

-- Renews the clip `p_clip_id` (writes its expiry) if it is kept while in use, not yet expired,
-- and due (kept_while_used_is_due), its version left as it is; passes over it while a write holds
-- it, which renews it by the same rule when it moves the version. The one renewal every load
-- makes, its caller deciding whether the requester may (a key's proof, a link's kind) on what it
-- read first: one racing a write that changes that renews at most once, which the write does too.
create or replace function copypaste.renew_kept_while_used(p_clip_id uuid)
returns void
language sql
volatile
set search_path = ''
set timezone = 'UTC'
as $$
  update copypaste.clips set expires_at = now() + make_interval(days => kept_days)
    where id = (
      select id from copypaste.clips
      where id = p_clip_id and kept_while_used and expires_at > now()
        and copypaste.kept_while_used_is_due(expires_at, kept_days)
      for update skip locked
    );
$$;

-- Every role may execute a new function by default: this is the service role's alone.
revoke execute on function copypaste.kept_while_used_is_due(timestamptz, int)
from public, anon, authenticated;

grant execute on function copypaste.kept_while_used_is_due(timestamptz, int) to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
