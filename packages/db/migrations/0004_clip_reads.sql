-- migrate:up
-- Reading a clip. A request that changes a clip without reading its text (an append, a setting,
-- a file, a deletion, a live-sync grant) reads it without the text: a row read whole into a
-- variable is read from TOAST, its text and state with it, up to several MB for a change of a
-- few bytes.

-- The clip's row without its text (content, CRDT state and snapshot) and its last save, read
-- without them: `ClipMetaRow` (`@copypaste/db`'s clip-rows.ts), which a sealed clip's answer is
-- made from. Null if no clip has the id.
create function copypaste.clip_without_text(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(r) from (
    select id, slug, encrypted, salt, key_check, key_kind, kdf_iterations, burn_after_read,
           owner_token_hash, version, snapshot_version, burn_version, expiry_version, created_at, updated_at,
           expires_at, kept_while_used, kept_days
    from copypaste.clips where id = p_clip_id
  ) r
$$;

-- Whether a file counts as the clip's: uploaded and not yet expired, or pending while it may still
-- be confirmed. Against the time now, not the transaction's start, which waiting for a lock may
-- have crossed. `isLiveFile` (`@copypaste/core`) holds the same; both run live-file-cases.ts there.
create function copypaste.clip_file_is_live(
  p_uploaded boolean,
  p_confirm_by timestamptz,
  p_expires_at timestamptz
)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select coalesce(
    case when p_uploaded then p_expires_at else p_confirm_by end > clock_timestamp(),
    false
  )
$$;

-- The clip's file rows, oldest first: every pending one, past its deadline too, and each uploaded
-- one still live (clip_file_is_live). An uploaded one past its expiry is left out: every request
-- treats it as gone before the cleanup deletes it. Stable, to read on its caller's snapshot.
create function copypaste.clip_files_of(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(f) order by f.created_at), '[]'::jsonb)
  from copypaste.clip_files f
  where f.clip_id = p_clip_id
    and (not f.uploaded or copypaste.clip_file_is_live(f.uploaded, f.confirm_by, f.expires_at))
$$;

-- The updates saved on top of the clip's stored state, as {"seq", "crdt_update"}, oldest first.
create function copypaste.clip_updates_of(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('seq', u.seq, 'crdt_update', u.crdt_update) order by u.seq),
    '[]'::jsonb
  )
  from copypaste.clip_updates u where u.clip_id = p_clip_id
$$;

-- Loads the clip named `p_slug`, expired or not, and renews it (writes its expiry) if kept while
-- in use: a load is a use. Renews one not yet expired, below kept_while_used_renew_below() of its
-- own days left, its version left as it is, unless a write holds it. Answers its row with a
-- `clip_files` array and a `clip_updates` one (seq and update, oldest first), or, when it is
-- still the clip made at `p_created_at` at version `p_version` (nulls: none held), only
-- clip_without_text, read without the text, as {"held": true, "clip": ...}; otherwise
-- {"held": false, "clip": ...}. Null if the name is free.
create function copypaste.find_and_renew_clip(
  p_slug text,
  p_created_at timestamptz default null,
  p_version int default null
) returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
begin
  -- Passing over a row a write holds: that write renews it.
  update copypaste.clips set expires_at = now() + make_interval(days => kept_days)
    where id = (
      select id from copypaste.clips
      where slug = p_slug and kept_while_used and expires_at > now()
        and expires_at < now() + copypaste.kept_while_used_renew_below(kept_days)
      for update skip locked
    );
  -- One statement, on one snapshot (its helpers are stable, so read on it too): a clip deleted
  -- or made again meanwhile is read whole or not at all, never half from each.
  return (
    select case
      when c.created_at = p_created_at and c.version = p_version
        then jsonb_build_object('held', true, 'clip', copypaste.clip_without_text(c.id))
      else jsonb_build_object('held', false, 'clip', to_jsonb(c) || jsonb_build_object(
        'clip_files', copypaste.clip_files_of(c.id),
        'clip_updates', copypaste.clip_updates_of(c.id)
      ))
    end
    from copypaste.clips c where c.slug = p_slug
  );
end;
$$;

-- Loads the clip named `p_slug`, expired or not, without its text: clip_without_text with its
-- `clip_files`, its `last_save_id` and whether it has a CRDT state stored (`has_crdt_state`),
-- which a whole save over the version before needs. Null if the name is free.
create function copypaste.find_clip_without_text(p_slug text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select copypaste.clip_without_text(c.id) || jsonb_build_object(
    'last_save_id', c.last_save_id,
    'has_crdt_state', c.crdt_state is not null,
    'clip_files', copypaste.clip_files_of(c.id)
  )
  from copypaste.clips c where c.slug = p_slug
$$;

-- What a text save refused for being behind the clip catches up from: clip_without_text with
-- its `crdt_snapshot` and `clip_updates`. Null if the clip is gone.
create function copypaste.find_clip_catch_up(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select copypaste.clip_without_text(c.id) || jsonb_build_object(
    'crdt_snapshot', c.crdt_snapshot,
    'clip_updates', copypaste.clip_updates_of(c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.clip_without_text(uuid),
  copypaste.clip_file_is_live(boolean, timestamptz, timestamptz),
  copypaste.clip_files_of(uuid),
  copypaste.clip_updates_of(uuid),
  copypaste.find_and_renew_clip(text, timestamptz, int),
  copypaste.find_clip_without_text(text),
  copypaste.find_clip_catch_up(uuid)
from public, anon, authenticated;

grant execute on function
  copypaste.clip_without_text(uuid),
  copypaste.clip_file_is_live(boolean, timestamptz, timestamptz),
  copypaste.clip_files_of(uuid),
  copypaste.clip_updates_of(uuid),
  copypaste.find_and_renew_clip(text, timestamptz, int),
  copypaste.find_clip_without_text(text),
  copypaste.find_clip_catch_up(uuid)
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration (packages/db/AGENTS.md).
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
