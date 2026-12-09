-- migrate:up
-- What the clips table keeps by itself, whatever wrote the row: how long a clip kept while in use
-- lasts, the save that wrote its version, the updates a fold made redundant, and a write proof
-- that changes only with its key.

-- ---------- kept while in use ----------

-- An open renews a clip kept `p_kept_days` while in use only below this much time left, so a clip
-- opened all day is written at most once a day: keptWhileUsedRenewBelowMinutes, a test reads both.
create function copypaste.kept_while_used_renew_below(p_kept_days int)
returns interval
language sql
immutable
set search_path = ''
set timezone = 'UTC'
as $$
  select make_interval(days => p_kept_days)
    - least(interval '1 day', make_interval(days => p_kept_days) / 2)
$$;

-- An expiry of null asks to keep the clip while in use for the `kept_days` the write gives, the
-- site's (create_clip, update_clip_at_version): it becomes the window from now. A write that moves
-- the version renews a clip kept so, by its own days; one that sets a fixed expiry ends keeping
-- it so.
create function copypaste.keep_while_used()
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
    elsif new.kept_while_used then
      new.expires_at := now() + make_interval(days => new.kept_days);
    end if;
  end if;
  return new;
end;
$$;

create trigger clips_keep_while_used
  before insert or update on copypaste.clips
  for each row execute function copypaste.keep_while_used();

-- ---------- the text ----------

-- Any change that moves the version forgets the save that wrote the last one, unless it names
-- its own: `last_save_id` names only the save that wrote the current version.
create function copypaste.forget_last_save()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
begin
  if new.last_save_id is not distinct from old.last_save_id then
    new.last_save_id := null;
  end if;
  return new;
end;
$$;

create trigger clips_forget_last_save
  before update of version on copypaste.clips
  for each row
  when (new.version is distinct from old.version)
  execute function copypaste.forget_last_save();

-- Updates folded into the state go, in the same statement that folds them.
create function copypaste.drop_folded_updates()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
begin
  delete from copypaste.clip_updates where clip_id = new.id and seq <= new.snapshot_version;
  return new;
end;
$$;

create trigger clips_drop_folded_updates
  after update of snapshot_version on copypaste.clips
  for each row
  when (new.snapshot_version > old.snapshot_version)
  execute function copypaste.drop_folded_updates();

-- ---------- the key ----------

-- A write proof comes from one root secret, which its key id names: a new one under the same id
-- would leave the slots and file keys under that id wrapping the old secret, which the foreign
-- keys on (clip_id, key_id) can't see. Raises 22023.
create function copypaste.refuse_write_proof_without_new_key()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
begin
  raise exception 'A new write proof takes a new key id' using errcode = '22023';
end;
$$;

create trigger clips_write_proof_moves_with_key
  before update of write_proof_hash on copypaste.clips
  for each row
  when (
    old.write_proof_hash is distinct from new.write_proof_hash
    and old.key_id is not distinct from new.key_id
  )
  execute function copypaste.refuse_write_proof_without_new_key();

-- Drops a clip's links once it turns burn-after-read, or its key changes (turning encryption on or
-- off included): however the change is made, no link outlives it. A rekey gives it new ones in
-- their place (rekey_clip_as_authorized).
create function copypaste.drop_clip_links()
returns trigger
language plpgsql
set search_path = ''
set timezone = 'UTC'
as $$
begin
  delete from copypaste.clip_links where clip_id = new.id;
  return new;
end;
$$;

create trigger clips_drop_links
  after update of burn_after_read, key_id on copypaste.clips
  for each row
  when (
    old.key_id is distinct from new.key_id or (new.burn_after_read and not old.burn_after_read)
  )
  execute function copypaste.drop_clip_links();

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.drop_clip_links(),
  copypaste.kept_while_used_renew_below(int),
  copypaste.keep_while_used(),
  copypaste.forget_last_save(),
  copypaste.drop_folded_updates(),
  copypaste.refuse_write_proof_without_new_key()
from public, anon, authenticated;

grant execute on function
  copypaste.drop_clip_links(),
  copypaste.kept_while_used_renew_below(int),
  copypaste.keep_while_used(),
  copypaste.forget_last_save(),
  copypaste.drop_folded_updates(),
  copypaste.refuse_write_proof_without_new_key()
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
