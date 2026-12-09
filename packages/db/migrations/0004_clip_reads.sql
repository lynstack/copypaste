-- migrate:up
-- Reading a clip. A request that changes a clip without reading its text (an append, a setting,
-- a file, a deletion, a live-sync grant) reads it without the text: a row read whole into a
-- variable is read from TOAST, its text and state with it, up to several MB for a change of a
-- few bytes.

-- The clip's key slots (`ClipKeySlotRow`), in the order they were given (seq): each row but its
-- clip id, which the caller holds; its key id stays, for a reader to check it is the clip's. An
-- empty array for a clip with none.
create function copypaste.clip_key_slots_of(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(
    jsonb_agg(to_jsonb(s) - 'clip_id' order by s.seq),
    '[]'::jsonb
  )
  from copypaste.clip_key_slots s where s.clip_id = p_clip_id
$$;

-- The links of the clip `p_clip_id`, in the order they were given: a JSON array of
-- {"link_id", "kind", "secret", "key_id"}, empty when it holds none.
create function copypaste.clip_links_of(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object('link_id', link_id, 'kind', kind, 'secret', secret, 'key_id', key_id)
      order by seq
    ),
    '[]'::jsonb
  )
  from copypaste.clip_links where clip_id = p_clip_id;
$$;

-- What the clip's live-sync channels are of (`clipTopics`): {"id", "burn_after_read",
-- "encrypted", "key_id", "clip_links": [{"link_id", "kind"}, in the order given]}
-- (`ChannelSubjectRow`); null if no clip has the id. A write not conditional on the clip's
-- version, which every write of its links moves, reads it under the clip's lock, before a change
-- of what it holds, and returns it (`announce_on`): the channels its devices are on as it
-- commits, which the API announces it on.
create function copypaste.channel_subject_of(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select jsonb_build_object(
    'id', c.id,
    'burn_after_read', c.burn_after_read,
    'encrypted', c.encrypted,
    'key_id', c.key_id,
    'clip_links', coalesce(
      (
        select jsonb_agg(jsonb_build_object('link_id', l.link_id, 'kind', l.kind) order by l.seq)
        from copypaste.clip_links l where l.clip_id = c.id
      ),
      '[]'::jsonb
    )
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

-- The clip's row without its text (content, CRDT state and snapshot), its last save and its entry
-- private key, read without them, with its key slots (`clip_key_slots`, clip_key_slots_of), its
-- links (`clip_links`, clip_links_of) and how many entries it holds unmerged
-- (`pending_entries`): `ClipMetaRow`
-- (`@copypaste/db`'s clip-rows.ts), which the response for a sealed clip is built from. Null if
-- no clip has the id.
create function copypaste.clip_meta(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select to_jsonb(r) || jsonb_build_object(
    'clip_key_slots', copypaste.clip_key_slots_of(r.id),
    'clip_links', copypaste.clip_links_of(r.id),
    'pending_entries', (select count(*) from copypaste.clip_entries e where e.clip_id = r.id)
  )
  from (
    select id, slug, encrypted, key_id, write_proof_hash, burn_after_read, owner_token_hash,
           version, snapshot_version, burn_version, expiry_version, created_at, updated_at,
           expires_at, kept_while_used, kept_days, entry_public_key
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
set timezone = 'UTC'
as $$
  select coalesce(
    case when p_uploaded then p_expires_at else p_confirm_by end > clock_timestamp(),
    false
  )
$$;

-- The clip's file rows, in the order they were registered (seq): every pending one, past its
-- deadline too, and each uploaded one still live (clip_file_is_live). An uploaded one past its
-- expiry is left out: every request treats it as gone before the cleanup deletes it. Stable, to
-- read on its caller's snapshot.
create function copypaste.clip_files_of(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(jsonb_agg(to_jsonb(f) order by f.seq), '[]'::jsonb)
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
set timezone = 'UTC'
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('seq', u.seq, 'crdt_update', u.crdt_update) order by u.seq),
    '[]'::jsonb
  )
  from copypaste.clip_updates u where u.clip_id = p_clip_id
$$;

-- Renews the clip `p_clip_id` (writes its expiry) if it is kept while in use, not yet expired,
-- and below kept_while_used_renew_below() of its own days left, its version left as it is; passes
-- over it while a write holds it, which renews it. The one renewal every load makes, its caller
-- deciding whether the requester may (a key's proof, a link's kind) on what it read first: one
-- racing a write that changes that renews at most once, which the write does too.
create function copypaste.renew_kept_while_used(p_clip_id uuid)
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
        and expires_at < now() + copypaste.kept_while_used_renew_below(kept_days)
      for update skip locked
    );
$$;

-- The clip `p_clip_id` as a load reads it whole: its row with a `clip_files` array, a
-- `clip_key_slots` one (clip_key_slots_of), a `clip_links` one (clip_links_of), a
-- `clip_updates` one (seq and update, oldest first) and how many entries it holds unmerged
-- (`pending_entries`), without its entry private key. Null for no clip. Stable, to read on its
-- caller's snapshot.
create function copypaste.whole_clip(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select to_jsonb(c) - 'entry_private_key' || jsonb_build_object(
    'clip_files', copypaste.clip_files_of(c.id),
    'clip_key_slots', copypaste.clip_key_slots_of(c.id),
    'clip_links', copypaste.clip_links_of(c.id),
    'clip_updates', copypaste.clip_updates_of(c.id),
    'pending_entries', (select count(*) from copypaste.clip_entries e where e.clip_id = c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

-- Loads the clip named `p_slug`, expired or not, and renews it if kept while in use
-- (renew_kept_while_used): a load is a use, but only for a requester proving its key, if it has
-- one (`p_write_proof_hashes`, the hashes of the proofs sent; empty: none sent); one without it
-- can't keep it alive. Returns {"held": false, "clip": ...}, the clip whole (whole_clip); or,
-- when it is still the clip made at `p_created_at` at version `p_version` (nulls: none held),
-- {"held": true, "clip": ...}, the clip being only clip_meta, read without the text.
-- Null if the name is free.
create function copypaste.find_and_renew_clip(
  p_slug text,
  p_write_proof_hashes text[],
  p_created_at timestamptz default null,
  p_version int default null
) returns jsonb
language plpgsql
volatile
set search_path = ''
set timezone = 'UTC'
as $$
begin
  perform copypaste.renew_kept_while_used(c.id) from copypaste.clips c
    where c.slug = p_slug
      and (c.write_proof_hash is null or c.write_proof_hash = any(p_write_proof_hashes));
  -- One statement, on one snapshot (its helpers are stable, so read on it too): a clip deleted
  -- or made again meanwhile is read whole or not at all, never half from each.
  return (
    select case
      when c.created_at = p_created_at and c.version = p_version
        then jsonb_build_object('held', true, 'clip', copypaste.clip_meta(c.id))
      else jsonb_build_object('held', false, 'clip', copypaste.whole_clip(c.id))
    end
    from copypaste.clips c where c.slug = p_slug
  );
end;
$$;

-- The clip `p_clip_id` as a request whose response carries no text reads it: clip_meta
-- with its `clip_files`, its `last_save_id` and whether it has a CRDT state stored
-- (`has_crdt_state`), which a whole save over the version before needs. Null for no clip.
create function copypaste.clip_without_text(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select copypaste.clip_meta(c.id) || jsonb_build_object(
    'last_save_id', c.last_save_id,
    'has_crdt_state', c.crdt_state is not null,
    'clip_files', copypaste.clip_files_of(c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

-- Loads the clip named `p_slug`, expired or not, without its text (clip_without_text). Null if the
-- name is free.
create function copypaste.find_clip_without_text(p_slug text)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select copypaste.clip_without_text(c.id) from copypaste.clips c where c.slug = p_slug
$$;

-- What a text save refused for being behind the clip catches up from: clip_meta with
-- its `crdt_snapshot` and `clip_updates`. Null if the clip is gone.
create function copypaste.find_clip_catch_up(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select copypaste.clip_meta(c.id) || jsonb_build_object(
    'crdt_snapshot', c.crdt_snapshot,
    'clip_updates', copypaste.clip_updates_of(c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

-- Loads the live clip a link's token hash names, by its id, never its name, which another clip
-- can take: {"link": {"link_id", "kind", "read_slot", "entry_key_mac"}, "clip": ...}, the clip
-- whole (whole_clip)
-- with `p_with_text`, else without its text (clip_without_text). Renews it if kept while in use
-- (renew_kept_while_used) when the link is of a kind in `p_renewing_kinds` (none: a request that
-- isn't a load). Null when no link has that hash, its clip expired, or the clip no longer holds it
-- when read (turned off, or dropped with a key change, meanwhile): a request racing that write
-- may still have renewed it once, as the write renews it too.
create function copypaste.find_and_renew_clip_by_link(
  p_token_hash text,
  p_renewing_kinds text[],
  p_with_text boolean
) returns jsonb
language plpgsql
volatile
set search_path = ''
set timezone = 'UTC'
as $$
declare
  found_link copypaste.clip_links;
begin
  select l.* into found_link
    from copypaste.clip_links l
    join copypaste.clips c on c.id = l.clip_id
    where l.token_hash = p_token_hash and c.expires_at > now();
  if not found then
    return null;
  end if;
  if found_link.kind = any(p_renewing_kinds) then
    perform copypaste.renew_kept_while_used(found_link.clip_id);
  end if;
  -- One statement, on one snapshot: the clip read holds the link, or nothing is read.
  return (
    select jsonb_build_object(
      'link', jsonb_build_object(
        'link_id', found_link.link_id, 'kind', found_link.kind,
        'read_slot', found_link.read_slot, 'entry_key_mac', found_link.entry_key_mac
      ),
      'clip', case when p_with_text then copypaste.whole_clip(c.id)
        else copypaste.clip_without_text(c.id)
      end
    )
    from copypaste.clips c
    where c.id = found_link.clip_id
      and exists (
        select from copypaste.clip_links l
        where l.clip_id = found_link.clip_id and l.link_id = found_link.link_id
      )
  );
end;
$$;

-- The entries the clip `p_clip_id` holds unmerged, oldest first, and what opens them:
-- {"entry_key": {"key_id", "public_key", "private_key"} (the clip's key id and that key's entry
-- key pair, the private key wrapped by its content key; null on an unencrypted clip),
-- "entries": [{"seq", "key_id", "entry"}], "links": the clip's links (`clip_links_of`), read
-- with the entries: a device opens an encrypted clip's entry only as one a link the clip holds
-- sent it}. Null for no clip.
create function copypaste.find_clip_entries(p_clip_id uuid)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
as $$
  select jsonb_build_object(
    'entry_key', case when c.key_id is not null then jsonb_build_object(
      'key_id', c.key_id,
      'public_key', c.entry_public_key,
      'private_key', c.entry_private_key
    ) end,
    'entries', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object('seq', e.seq, 'key_id', e.key_id, 'entry', e.entry) order by e.seq
        )
        from copypaste.clip_entries e where e.clip_id = c.id
      ),
      '[]'::jsonb
    ),
    'links', copypaste.clip_links_of(c.id)
  )
  from copypaste.clips c where c.id = p_clip_id
$$;

-- ---------- privileges ----------

-- Every role may execute a new function by default: these are the service role's alone.
revoke execute on function
  copypaste.channel_subject_of(uuid),
  copypaste.clip_links_of(uuid),
  copypaste.find_and_renew_clip_by_link(text, text[], boolean),
  copypaste.renew_kept_while_used(uuid),
  copypaste.whole_clip(uuid),
  copypaste.clip_without_text(uuid),
  copypaste.clip_key_slots_of(uuid),
  copypaste.clip_meta(uuid),
  copypaste.clip_file_is_live(boolean, timestamptz, timestamptz),
  copypaste.clip_files_of(uuid),
  copypaste.clip_updates_of(uuid),
  copypaste.find_and_renew_clip(text, text[], timestamptz, int),
  copypaste.find_clip_without_text(text),
  copypaste.find_clip_catch_up(uuid),
  copypaste.find_clip_entries(uuid)
from public, anon, authenticated;

grant execute on function
  copypaste.channel_subject_of(uuid),
  copypaste.clip_links_of(uuid),
  copypaste.find_and_renew_clip_by_link(text, text[], boolean),
  copypaste.renew_kept_while_used(uuid),
  copypaste.whole_clip(uuid),
  copypaste.clip_without_text(uuid),
  copypaste.clip_key_slots_of(uuid),
  copypaste.clip_meta(uuid),
  copypaste.clip_file_is_live(boolean, timestamptz, timestamptz),
  copypaste.clip_files_of(uuid),
  copypaste.clip_updates_of(uuid),
  copypaste.find_and_renew_clip(text, text[], timestamptz, int),
  copypaste.find_clip_without_text(text),
  copypaste.find_clip_catch_up(uuid),
  copypaste.find_clip_entries(uuid)
to service_role;

-- migrate:down
-- Forward only: a migration is never undone, as undoing one would drop what clips hold. Fix one
-- with a new migration.
do $$ begin raise exception 'CopyPaste migrations are forward only: add a new one instead'; end $$;
