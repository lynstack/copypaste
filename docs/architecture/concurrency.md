# Concurrency

Many devices can change one clip at once, and any request can be lost on a bad network. Two rules
keep the clip consistent:

1. **Every write is conditional** on what it was checked against, and checked again under the
   clip's row lock. There is never a check-then-update that a concurrent request can slip
   between. Every write to a clip that exists is conditional on it still being live too
   (`lock_live_clip`, which reads the clock once it holds the lock): one that waited past the
   expiry is refused as gone, and never brings back a clip kept while in use.
2. **A write whose answer is lost is sent again, unchanged, and lands at most once.**

The client's side is in `packages/react/src/pages/clip/model/text` (`text-saver.ts`,
`text-appender.ts`, `refused-save.ts`, `server-record.ts`); the server's in
`packages/server/src/clip-save.ts` and the SQL functions.

## Versions

Every change a load would show moves the clip's version: text, settings, expiry, and confirming
or removing a file. A pending upload shows nowhere, so it doesn't.

A device whose copy is current sends its version in the load's `If-None-Match`. If the clip is
unchanged, the server reads only the row and answers `304` with no body, so a catch-up load costs
almost nothing. Opening a clip makes two: the load, then the catch-up when its channel joins. (A
stranger loading a sealed burn-after-read clip always gets a full answer.)

## Text: merging

The text is a Yjs CRDT (`@copypaste/crdt`). Yjs was chosen over Automerge or Loro,
which ship about 1.2 MB of WebAssembly to every clip page.

The server stores a **state** (encrypted like the text, with deleted words removed) and the
**updates** saved since (`clip_updates`), which every reader merges in. Devices that seed from
the same stored text build the same first state, so their edits merge even before any state is
stored.

A save is one of two kinds:

- **Append.** The device sends only what it holds beyond the server: a Yjs update, encrypted like
  the text. It goes over the version the device merged, however many saves others made since; the
  answer brings those saves back, and the device merges them. Updates merge in any order, so an
  append is refused as behind only when its version is older than the last whole save, or newer
  than the clip's (`append_clip_update_as_authorized`).
- **Whole save.** A save that deletes words the server holds sends the whole text and state
  instead, so a deleted word never stays readable in an old update. So do a change of encryption,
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
(`409 settingChanged`). Text saved meanwhile never blocks it, an older change can't land after a
newer one, and a copy sent again while the first lands can't apply twice.

A tab sends its changes to one setting one at a time, each after the previous one is answered. If
a burn-after-read change is refused, the tab loads the clip: it is done if the clip already has
the value, and otherwise says another device changed it.

Burn-after-read chosen on a name with no clip yet belongs to the tab, which every page shows,
and the create that makes the clip carries it (`TabBurn`). It is for a clip made after the newest
the page choosing it knew gone: one the tab had found before a load of that page found the name
free. The first such clip any page of the tab then takes under the name (by any answer, a load, or
found sealed) settles the choice; a late answer about a clip deleted since doesn't. The tab's own
clip (one this device owns, found after the tab sent a create, whether its answer came or was
lost) gets the setting chosen last, as a change of that clip, when it was chosen again on the way.
Ownership is the device's, so a clip another tab of the same browser made counts as the tab's own.
Of a clip made elsewhere, every page says burn-after-read isn't on if it was chosen and the clip
hasn't it.

Deleting a clip, and registering, confirming or removing a file, depend on the clip only through
burn-after-read, so each is conditional on burn-after-read alone, and on the clip being live.
Text saves don't hold them back.

A reveal burns the clip only under the key the reader opened it with, its passphrase's or its
secret link's (`expectSalt`), compared under the row lock in `burn_clip`: a key changed since is
refused (`409 encryption`), deleting nothing. The burn keeps when its files go
(`files_deleted_after`), so the reader's request sent again gets links that end with the files.

## Writes sent again

Every write except a text save (create, change of burn-after-read, expiry or encryption, delete,
reveal, file registration) carries the standard `Idempotency-Key` header, the same on every copy.

- **Server.** It stores the key with the change, in the same transaction (`clip_requests`, for
  24 hours; a reveal's for as long as its files can be fetched). A copy sent again gets the same
  answer, built from the clip as it is now (`replayed: true` on a save). A refusal is checked
  against the stored keys again, since a copy may have landed meanwhile. So every keyed write is
  conditional on something its first copy changes, and a copy checked before the first landed is
  refused by it: a create on the name being free, a change on its setting's count (an expiry
  change must name `baseExpiryVersion`), a delete or reveal on the clip existing.
- **Browser.** A write whose answer may be lost (no answer, a timeout, a server error, a rate
  limit) goes again, unchanged, until the server answers it for good (`sendUntilAnswered` in
  `@copypaste/client/outbox`), for 23 hours (a reveal for 9 minutes). After that a copy could be
  taken for a new write. A create that landed but whose answer never got back (its tab closed
  first, or 23 hours passed) leaves the clip behind, owned, under a name no one saw, until it
  expires.
- **No key needed.** Confirming an upload changes nothing the second time once the first is
  recorded, even when both found it pending: each copied the upload to a key of its own, and only
  the first's is recorded. A confirmation whose answer is lost keeps its copy, which may be the
  file's now; its tombstone deletes it if not. A removal that finds the file gone takes it as
  removed. A failed upload withdraws its registration the same way, going again until answered,
  so it never keeps its file slot for long.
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
each write until it is answered:

- a write goes once the earlier ones in its lane have;
- the clip shows the setting a pending change gives it;
- what depends on a write that may still land waits: no text on the channel while burn-after-read
  may be turning on, nothing in plain while encryption may be;
- the clip's status says which change can't reach the server yet, and why one failed;
- a reveal that burned the clip shows on every page of the tab, and on one opened later that
  finds the name empty while the clip's files can still be fetched (`BURN_FILE_GRACE_MINUTES`); a
  reveal another page asked for meanwhile sends nothing.

## Refusals

| Refusal                | When                                                                                                                          | What the device does                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `stale` (409)          | A whole save over an old version, an append older than the last whole save, or a save naming a clip made again under the name | Merges and saves again (below)                                                                                       |
| `encryption` (409)     | A text save under a key the clip no longer uses (each save names its key's salt)                                              | Offers its unsaved words; merges them once unlocked under the new key (its passphrase, or a link holding its secret) |
| `replaced` (409)       | A change to a clip that was deleted and made again under the name                                                             | Says nothing changed, and shows the new clip                                                                         |
| `deniedEdit` (403)     | Burn-after-read was turned on since                                                                                           | Loads the clip, shows it sealed, offers its words                                                                    |
| `settingChanged` (409) | A setting changed since the tab last saw it                                                                                   | Says another device changed it                                                                                       |

Every change to a clip that exists names the clip it was asked for, by its creation time
(`ClipRef`): a save (`mustExist`) in the body as `baseCreatedAt`, any other in the
`x-clip-created-at` header. A request that names none is refused (400), and a body that names none
doesn't compile (`SaveClipRequest`'s type): the page sends a change only from a doc that took the
clip (`clipTakenBase`); a text save loads the clip first otherwise.

A `stale` refusal to a device allowed the text, under the key it saved with, carries `catchUp`:
the last snapshot a whole save sent (`crdt_snapshot`, up to 64 KB) and the updates stored on top
of it. A device whose document holds that snapshot merges and saves again without a load; any
other loads the clip first. After three refusals in a row it backs off like any failed save, and
never gives the words up.

## Files and the cleanup

Registering an upload is atomic and counts toward the file limit, and toward the site's file storage
(`FILE_STORAGE_LIMIT_MB`, `file_storage_bytes`): every confirmed file's row, and every object queued
and not yet deleted, by the most it may hold (`storage_gc.size`), so a file removed counts until its
object is deleted and forgotten. The clip's row lock orders registrations to one clip, and a lock
every registration takes after it (`pg_advisory_xact_lock`) orders those to different clips, so two
can't both take the last of the room. It gives the upload a deadline (`confirm_by`, 30 minutes) and
queues a tombstone in `storage_gc` for the key its link writes, which stays whatever happens, due
once an upload begun by that deadline can no longer land (`UPLOAD_LANDS_WITHIN_SECONDS`, a day
later, as the store checks a link only as an upload starts). Each confirmation then queues a
tombstone for a key of its own (`begin_clip_file_copy_as_authorized`), due at the same deadline or
once a copy begun then can no longer land (`COPY_LANDS_WITHIN_SECONDS`, as a store may finish one
after the request gave up), whichever is later, copies the upload there, and records that key as the
file's, lifting its tombstone, if the file is still pending under the row lock. A copy no
confirmation records is deleted by its confirmation and forgotten, but for one the store didn't
answer for, which it may finish after the deletion: that one's tombstone stays queued until it falls
due. So an abandoned upload is cleaned up too, and a file once confirmed is never written again. A
pending file's row names no object: deleting it queues nothing. A confirmation that finds the
upload, or its copy, larger than the site stores removes the file only while it is still pending
(`remove_pending_clip_file_as_authorized`): one a racing confirmation stored meanwhile is kept, and
answered as stored.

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

No word is given up to a refusal. Words that can't merge, or that a closed editor or an
encryption change leaves behind, are offered to copy ([Saving](saving.md)).
