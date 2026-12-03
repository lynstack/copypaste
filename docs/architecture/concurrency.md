# Concurrency

Many devices can change one clip at once, and any request can be lost on a bad network. Two rules
keep the clip consistent:

1. **Every write is conditional** on what it was checked against, and checked again under the
   clip's row lock. There is never a check-then-update that a concurrent request can slip
   between. Every write to a clip that exists is conditional on it still being live too
   (`lock_live_clip`, which reads the clock once it holds the lock): one that waited past the
   expiry is refused as gone, and never brings back a clip kept while in use.
2. **A write whose response is lost is retried unchanged, and commits at most once.**

The client's side is in `packages/react/src/pages/clip/model/text` (`text-saver.ts`,
`text-appender.ts`, `refused-save.ts`, `server-record.ts`); the server's in
`packages/server/src/clip-save.ts` and the SQL functions.

## Versions

Every change a load would show moves the clip's version: text, settings, expiry, and confirming
or removing a file. A pending upload shows nowhere, so it doesn't.

A device whose copy is current sends its version in the load's `If-None-Match`. If the clip is
unchanged, the server reads only the row and responds `304` with no body, so a catch-up load costs
almost nothing. Opening a clip makes two: the load, then the catch-up when its channel joins. (A
stranger loading a sealed burn-after-read clip always gets a full response.)

## Text: merging

The text is a Yjs CRDT (`@copypaste/crdt`). Yjs was chosen over Automerge or Loro,
which ship about 1.2 MB of WebAssembly to every clip page.

The server stores a **state** (encrypted like the text, with deleted text removed) and the
**updates** saved since (`clip_updates`), which every reader merges in. Devices that seed from
the same stored text build the same first state, so their edits merge even before any state is
stored.

A save is one of two kinds:

- **Append.** The device sends only what it holds beyond the server: a Yjs update, encrypted like
  the text. It goes over the version the device merged, however many saves others made since; the
  response brings those saves back, and the device merges them. Updates merge in any order, so an
  append is refused as behind only when its version is older than the last whole save, or newer
  than the clip's (`append_clip_update_as_authorized`).
- **Whole save.** A save that deletes text the server holds sends the whole text and state
  instead, so deleted text never stays readable in an old update. So do a change of encryption,
  and a fold once the updates pile up (50, or 256 KB). A whole save folds the updates in and is
  conditional on the version.

The server refuses an append past 500 updates, or past the state's 2 MB cap with the updates
together (`409 logFull`); the device folds first.

### This tab's own saves

Every text save names itself (`saveId`), and the row records the save that wrote its version
(`last_save_id`). A save sent while another is in flight names it (`besideSaveId`), and may go
over the version before it when that save alone wrote since.

## Settings

Burn-after-read and the expiry each keep their own change count (`burn_version`,
`expiry_version`). A change is sent over the count as the tab last saw it (`baseBurnVersion`,
`baseExpiryVersion`, which the API requires), and refused only if that setting changed since
(`409 settingChanged`). Text saved meanwhile never blocks it, an older change can't commit after a
newer one, and a retry while the first commits can't apply twice.

A tab sends its changes to one setting one at a time, each after the server has responded to the
previous one for good. If a burn-after-read change is refused, the tab loads the clip: it is done
if the clip already has the value, and otherwise says another device changed it.

Burn-after-read chosen on a name with no clip yet belongs to the tab, which every page shows,
and the create that makes the clip carries it (`TabBurn`). It is for a clip made after the newest
the page choosing it knew gone: one the tab had found before a load of that page found the name
free. The first such clip any page of the tab then takes under the name (by any response, a load, or
found sealed) settles the choice; a late response about a clip deleted since doesn't. The tab's own
clip (one this device owns, found after the tab sent a create, whether its response came or was
lost) gets the setting chosen last, as a change of that clip, when it was chosen again while the
create was in flight.
Ownership is the device's, so a clip another tab of the same browser made counts as the tab's own.
Of a clip made elsewhere, every page says burn-after-read isn't on if it was chosen and the clip
hasn't it.

Deleting a clip, and registering, confirming or removing a file, depend on the clip only through
burn-after-read and its key (who may make them, and with which key's proof), so each is
conditional on burn-after-read and the clip's key id as it was authorized under (a registration
on the key its file is sealed under, refused `409 fileEncryptionChanged`; the others return
"changed" and are checked again, so a proof of a key replaced meanwhile is refused), and on the
clip being live. Text saves don't hold them back.

A write is announced on the channels the clip's devices are on as it commits, which its read
links move ([Live sync](live-sync.md#channels)) whatever the write was conditional on. A write
conditional on the clip's version is announced on the clip it was checked against, as every
write of its links moves the version. Any other (a delete, a file confirmed or removed, a link
given or turned off) returns the clip as it found it under the lock (`announce_on`,
`channel_subject_of`), and is announced on that; an append, a slot added or a reveal, on the clip
its SQL function returns, read under the lock. A device that hasn't joined the new channels yet
hears of the write at its next load, as it joins them.

An encrypted clip changes its key, or gains a way to open it, by a write of its own, never
by a save:

- **Adding a slot** (`POST /api/clip/key-slots`) is conditional on the key the slot wraps
  (`expectKeyId`, `409 encryption` under another), on burn-after-read, on room for a slot of its
  kind (`409 keySlotsFull`), and on its slot id being new (another request's is `409 slotTaken`).
  A retry that finds its first copy's record under the clip's lock gets the clip as it is now in
  its response. It moves the version on, so a load shows the slot.
- **A rekey** (`POST /api/clip/key`) gives the clip a new key, keys an unencrypted clip, or turns
  one unencrypted, with its whole text sealed under the new key. It is conditional on the key it
  replaces (`expectKeyId`, `409 encryption`), on the slots it replaces (`expectSlotIds`,
  `409 slotsChanged` once a slot was added or revoked since, asked before the version, which that
  moved too: the device loads the clip and decides again what the new key keeps), on the version
  the text was sealed at (`baseVersion`, `409 stale` with no catch-up: the device loads the clip
  and seals it again), on the clip's live files, pending ones included (each one's key wrapped
  again, `409 filesChanged` unless the new key names exactly those), on the clip's read-only and
  write-only links at that version (`links`, one new link in place of each, of the same kinds,
  `409 linksChanged` otherwise: the device loads the clip and gives its links new ones again), on
  the clip holding no entry a write-only link sent into it (`409 entriesPending`: one sealed to
  the old key's entry key would open under no key after, so a device merges or drops them
  first), and on burn-after-read. The links it sends replace the clip's in the same transaction. No
  other write changes a clip's key (`update_clip_at_version` refuses its columns): a save naming
  an existing clip (`mustExist`) and sending `encrypted` is refused (400), and a create sending a
  key that finds the name taken saves its text alone, refused under another key
  (`409 encryption`, or `403 keyRequired` without that clip's key's proof).

A clip's read-only and write-only links change by writes of their own, which move the version on
so a load shows them:

- **Giving a link** (`POST /api/clip/links`) is conditional on burn-after-read and on the clip's
  key (both "changed": checked again, refused once its creator may no longer), on the id its
  device chose being none of the clip's links' (`409 linkTaken`), on the link it replaces still
  being the clip's, of that kind (`409 linksChanged`), and, when it replaces none, on the clip
  holding fewer than the site's `CLIP_MAX_LINKS_PER_KIND` of its kind (`409 linksFull`). A link
  given in place of another takes its place in the order given. Its secret must be in the clip's
  form, as written or sealed (`409 encryption`). It requires an `Idempotency-Key` (400 without
  one), as its token is unique: a retry that finds its first copy's record under the clip's lock
  gets that copy's link and the clip's links as they are now. A clip that burns after reading
  holds none, whatever a request was authorized against.
- **Turning a link off** (`DELETE /api/clip/links/[linkId]`) is conditional on burn-after-read
  and the clip's key, and done when the link is already off, so it carries no key; only a link
  taken moves the version on and tells the clip's devices.
- A clip turning burn-after-read, or changing its key, drops its links, however the change is
  made (`clips_drop_links`); a rekey then adds the links it sends in their place.

What a write-only link's holder sends into a clip (an entry) is kept apart from its text
(`clip_entries`) until a device that may edit the clip merges it:

- **Sending an entry** (`POST /api/clip/by-link/entries`) is conditional on the clip still
  holding the link, on burn-after-read (both "changed": the link is read again, and refused
  `404 linkGone` once it is off), on the key the entry was sealed to, or none (`409 encryption`),
  and on room for it: `MAX_PENDING_ENTRIES` entries, `MAX_PENDING_ENTRY_BYTES` together
  (`409 entriesFull`). It moves no version and renews nothing, so a link's holder can neither
  keep a clip alive nor make a save of its text stale. It requires an `Idempotency-Key` (400
  without one): a retry is answered as sent from its record, by the key alone.
- **Merging entries** rides the append that stores the update merging them
  (`PUT /api/clip`, `entries`): the append names the entries it read, those up to one and how
  many, and takes them from the clip in the same transaction, refused `409 entriesChanged`,
  storing nothing, once another device took any of them. Entries only ever go oldest first, so
  the count says whether they are still the ones read, and an entry is merged once. A device
  builds the update apart from the text it shows, and merges it into that only once the append
  committed. An encrypted clip's entry is opened with the secrets of the links the clip held as
  the entries were read, in one read (`find_clip_entries`): an entry no link of those sent
  merges nothing and is taken with the rest
  ([Security](security.md#encryption)).
- **Dropping entries** (`DELETE /api/clip/entries`) is conditional the same way, on
  burn-after-read and on the clip's key; it carries no key, as a copy that finds them gone
  (`409 entriesChanged`) reads the clip's entries again like any other.
- **A rekey** is refused while the clip holds entries (`409 entriesPending`, above).

A reveal burns the clip only under the key the reader opened it with, its passphrase's or its
secret link's (`expectKeyId`), compared under the row lock in `burn_clip`: a key changed since is
refused (`409 encryption`), deleting nothing. The burn keeps when its files go
(`files_deleted_after`), so the reader's retried request gets links that end with the files.

## Writes sent again

Every write except a text save, a link turned off and entries dropped (create, change of
burn-after-read, expiry or encryption, a key slot added, a rekey, a link given, an entry sent,
delete, reveal, file registration) carries the standard `Idempotency-Key` header, the same on
every copy.

- **Server.** It stores the key with the change, in the same transaction (`clip_requests`, for 24
  hours; a reveal's for as long as its files can be fetched). A retry gets the same response,
  built from the clip as it is now (`replayed: true` on a save). A refusal is checked against the
  stored keys again, since a copy may have committed meanwhile. So every keyed write is
  conditional on something its first copy changes, and a copy checked before the first committed is
  refused by it: a create on the name being free, a change on its setting's count (an expiry change
  must name `baseExpiryVersion`), a slot or link added on its record under the clip's lock, a rekey
  on the clip's version and key, a delete or reveal on the clip existing. A retry of a change of a
  clip's key (a slot added, a rekey) gets the response its creator would get, whatever key the clip
  has now: it was carried out proving the key it replaced, its device takes the new one only with
  the response, and the response holds only what the creator reads without the key.
- **Browser.** A write that gets no response, none in time, a server error or a rate limit is
  retried unchanged until the server responds to it for good (`sendUntilAnswered` in
  `@copypaste/client/outbox`), for 23 hours (a reveal for 9 minutes). After that a copy could be
  taken for a new write. A create that committed but whose response never got back (its tab closed
  first, or 23 hours passed) leaves the clip behind, owned, under a name no one saw, until it
  expires.
- **No key needed.** Confirming an upload changes nothing the second time once the first is
  recorded, even when both found it pending: each copied the upload to a key of its own, and only
  the first's is recorded. A confirmation whose response is lost keeps its copy, which may be the
  file's now; its tombstone deletes it if not. A removal that finds the file gone takes it as
  removed, and so does a link turned off. A failed upload withdraws its registration the same
  way, retrying until the server responds for good, so it never keeps its file slot for long.
- **Files.** Two copies of one file registration never both register a file: the database checks
  the key under the clip's lock.

A load settles nothing: the server may still take a copy after it. Every keyed write takes an
`IdempotencyKey`, a type only `sendUntilAnswered` mints, so none is sent around it.

Text saves have their own mechanism (`saveId`, `besideSaveId` and CRDT merges) and carry no key:
`saveText` and `append`, which only the text savers may call, on whatever object (ESLint
`no-restricted-properties`).

### The tab's outbox

The clip page sends these writes through its tab's outbox (`ClipInTab`), one lane per kind. Every
page of the tab (a language switch mounts a new page while the old one's saves still run) sees
each write until the server responds to it for good:

- a write goes once the earlier ones in its lane have;
- the clip shows the setting a pending change gives it;
- what depends on a write that may still commit waits: no text on the channel while
  burn-after-read may be turning on, no plaintext while encryption may be;
- the clip's status says which change can't reach the server yet, and why one failed;
- a reveal that burned the clip shows on every page of the tab, and on one opened later that
  finds the name empty while the clip's files can still be fetched (`BURN_FILE_GRACE_MINUTES`); a
  reveal another page asked for meanwhile sends nothing.

## Refusals

| Refusal                | When                                                                                                                                                  | What the device does                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `stale` (409)          | A whole save over an old version, an append older than the last whole save, or a save naming a clip made again under the name                         | Merges and saves again (below)                                                                                    |
| `encryption` (409)     | A text save under a key the clip no longer uses (each save names its key's id), or a change of its key or its files under another key than the clip's | Offers its unsaved text; merges it once unlocked under the new key (its passphrase, or a link holding its secret) |
| `replaced` (409)       | A change to a clip that was deleted and made again under the name                                                                                     | Says nothing changed, and shows the new clip                                                                      |
| `deniedEdit` (403)     | Burn-after-read was turned on since                                                                                                                   | Loads the clip, shows it sealed, offers its unsaved text                                                          |
| `settingChanged` (409) | A setting changed since the tab last saw it                                                                                                           | Says another device changed it                                                                                    |

Every change to a clip that exists names the clip it was asked for, by its creation time
(`ClipRef`): a save (`mustExist`) in the body as `baseCreatedAt`, any other in the
`x-clip-created-at` header. A request that names none is refused (400), and a body that names none
doesn't compile (`SaveClipRequest`'s type): the page sends a change only from a doc that took the
clip (`clipTakenBase`); a text save loads the clip first otherwise.

A `stale` refusal to a device allowed the text, under the key it saved with, carries `catchUp`:
the last snapshot a whole save sent (`crdt_snapshot`, up to 64 KB) and the updates stored on top
of it. A device whose document holds that snapshot merges and saves again without a load; any
other loads the clip first. After three refusals in a row it backs off like any failed save, and
never gives the text up.

## Files and the cleanup

Registering an upload is atomic and counts toward the file limit, and toward the site's file storage
(`FILE_STORAGE_LIMIT_MB`, `file_storage_bytes`): every confirmed file's row, and every object queued
and not yet deleted, by the most it may hold (`storage_gc.size`), so a file removed counts until its
object is deleted and forgotten. The clip's row lock orders registrations to one clip, and a lock
every registration takes after it (`pg_advisory_xact_lock`) orders those to different clips, so two
can't both take the last of the room. It gives the upload a deadline (`confirm_by`, 30 minutes) and
queues a tombstone in `storage_gc` for the key its link writes, which stays whatever happens, due
once an upload begun by that deadline can no longer complete (`UPLOAD_LANDS_WITHIN_SECONDS`, a day
later, as the store checks a link only as an upload starts). Each confirmation then queues a
tombstone for a key of its own (`begin_clip_file_copy_as_authorized`), due at the same deadline or
once a copy begun then can no longer complete (`COPY_LANDS_WITHIN_SECONDS`, as a store may finish
one after the request gave up), whichever is later, copies the upload there, and records that key as
the file's, lifting its tombstone, if the file is still pending under the row lock. A copy no
confirmation records is deleted by its confirmation and forgotten, but for one the store didn't
respond to, which it may finish after the deletion: that one's tombstone stays queued until it falls
due. So an abandoned upload is cleaned up too, and a file once confirmed is never written again. A
pending file's row names no object: deleting it queues nothing. A confirmation that finds the
upload, or its copy, larger than the site stores removes the file only while it is still pending
(`remove_pending_clip_file_as_authorized`): one a racing confirmation stored meanwhile is kept, and
returned as stored.

The cleanup claims each object it deletes under its tombstone's lock, skipping one a confirm
holds. A confirm that finds its copy's tombstone claimed or gone is refused (`uploadExpired`),
even within its deadline, because the copy may already be deleted.

Confirming gives a file its expiry (`expires_at`, the site's `fileLifetimeDays` from then). Past
it, the file is gone to every request, as an expired clip is: loads leave it out
(`clip_files_of`), it no longer counts toward the file limit or blocks an encryption change
(`clip_file_is_live`), and the cleanup deletes its row, which queues its object. Nothing moves the
clip's version or is announced when a file expires: each page counts down to the expiry it was
told and shows the file as deleted then (`useExpiredFiles`), and a load no longer lists it.

## What a person sees

No text is given up to a refusal. Text that can't merge, or that a closed editor or an
encryption change leaves behind, is offered to copy ([Saving](saving.md)).
