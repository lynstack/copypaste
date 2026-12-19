# Concurrency

This page is for a developer who adds or changes a write to a clip: a route, a SQL function, or the
code of the page that sends it. It says what each write is conditional on, which refusal it gets
when that no longer holds, and what the device does next. It also says how a write whose response
was lost is sent again without committing twice.

Many devices can change one clip at once, and any request can be lost on a bad network. Two rules
keep the clip consistent:

1. **Every write is conditional** on what it was checked against, and checked again under the
   clip's row lock. There is never a check-then-update that a concurrent request can slip
   between. Every write to a clip that exists is also conditional on the clip still being live
   (`lock_live_clip`, which reads the clock once it holds the lock). A write that waited past the
   expiry is refused as gone, and never brings back a clip kept while in use.
2. **A write whose response is lost is retried unchanged, and commits at most once.**

Two terms recur below:

- A write that **moves the version on** changes something a load would show, so a device that
  loads the clip sees it.
- A SQL function that returns **"changed"** found the clip's burn-after-read or its key different
  from what the request was authorized under. The route then reads the clip again and checks the
  authorization again, so a proof of a key replaced meanwhile is refused.

## Versions

Every change a load would show moves the clip's version: text, settings, expiry, and confirming
or removing a file. A pending upload shows nowhere, so it doesn't.

A device whose copy is current sends its version in the load's `If-None-Match`. If the clip is
unchanged, the server reads only the row and responds `304` with no body, so a catch-up load costs
almost nothing. Opening a clip makes two loads: the first one, then the catch-up when its channel
joins. A stranger loading a sealed burn-after-read clip always gets a full response.

## Text: merging

The text is a Yjs CRDT (`@copypaste/crdt`). Yjs was chosen over Automerge or Loro,
which ship about 1.2 MB of WebAssembly to every clip page.

The server stores a **state** (encrypted like the text, with deleted text removed) and the
**updates** saved since (`clip_updates`), which every reader merges in. Devices that seed from
the same stored text build the same first state, so their edits merge even before any state is
stored.

A save is one of two kinds:

- **Append.** The device sends only what it holds beyond the server: a Yjs update, encrypted like
  the text. It goes over the version the device merged, however many saves others made since. The
  response brings those saves back, and the device merges them. Updates merge in any order, so an
  append is refused as behind only when its version is older than the last whole save, or newer
  than the clip's (`append_clip_update_as_authorized`).
- **Whole save.** A save that deletes text the server holds sends the whole text and state
  instead, so deleted text never stays readable in an old update. So do a change of encryption,
  and a fold once the updates pile up (50, or 256 KB). A whole save folds the updates in, and is
  conditional on the version it names (`baseVersion`), which one with a state must name. Text
  sent without it replaces whatever the clip holds (last write wins). A create that finds the
  name taken is such a save of its text alone (`textSaveFromCreate`), unless it sends a state
  (`409 stale`: its device merges and saves again) or `createOnly` (`409 nameTaken`).

The server refuses an append past 500 updates, or past the site's cap on a state (2 MB on the
default site, `maxCrdtStateBytes`) with the updates together (`409 logFull`). The device folds
first. A whole save, a create or a change of encryption whose state is past that cap is refused as
text past its limit is (`413 tooLarge`).

### This tab's own saves

Every text save names itself (`saveId`), and the row records the save that wrote its version
(`last_save_id`). A save sent while another is in flight names that other save (`besideSaveId`).
It may go over the version before that save, when that save alone wrote since.

## Settings

Burn-after-read and the expiry each keep their own change count (`burn_version`,
`expiry_version`).

| Write                       | Conditional on (the field that carries it)                       | Refusal, and what the device does next                                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A change of burn-after-read | The setting's count as the tab last saw it (`baseBurnVersion`)   | `409 settingChanged` if that setting changed since. The tab loads the clip: it is done if the clip already has the value, and otherwise says another device changed it. |
| A change of the expiry      | The setting's count as the tab last saw it (`baseExpiryVersion`) | `409 settingChanged` if that setting changed since. The tab says another device changed it.                                                                             |

The API requires both fields on a clip that exists. The route compares the count with the clip as
it read it (`checkUpdate`, `assertExpiryUnchanged`), and the write is conditional on the clip's
whole version (`update_clip_at_version`). So:

- text saved meanwhile moves the version: the change is read and checked again
  (`changeUntilSettled`), and is never refused `settingChanged` for it, though under writes that
  keep moving the version it ends `503 busy` after `MAX_CHANGE_ATTEMPTS`;
- an older change can't commit after a newer one;
- a retry while the first copy commits can't apply twice.

A tab sends its changes to one setting one at a time, each after the server has responded to the
previous one for good.

Burn-after-read can be chosen on a name with no clip yet. The create that makes the clip carries
the choice (`TabBurn`). If the clip turns out to be one another device made without it, every page
of the tab says burn-after-read isn't on. [The clip page](clip-page.md#model) says how the tab
keeps the choice and settles it.

## Deletes and files

Deleting a clip, and registering, confirming or removing a file, depend on the clip only through
burn-after-read and its key: these decide who may make the write, and with which key's proof. Text
saves don't hold them back.

| Write                              | Conditional on                                                                                   | Refusal, and what happens next                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| Registering a file                 | Burn-after-read, the key the file is sealed under, and the clip being live                       | `409 fileEncryptionChanged` under another key             |
| Deleting a clip                    | Burn-after-read and the clip's key id as the write was authorized under, and the clip being live | Returns "changed", and the authorization is checked again |
| Confirming a file, removing a file | The same                                                                                         | The same                                                  |

## Announcing a write

A write is announced on the channels the clip's devices are on once it commits, after the
response and at best effort: a failure is logged (`announce_error`), and the request still
succeeds. A change of the clip's read-only links moves those channels
([Live sync](live-sync.md#channels)), whatever the write was conditional on. So each write is
announced on a clip read under the lock:

| Write                                                                                             | Announced on                                                                                                 |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| One conditional on the clip's version                                                             | The clip it was checked against: every write of the clip's links moves the version                           |
| A delete, a file confirmed or removed, a link given or turned off, an entry sent, entries dropped | The clip as the write found it under the lock, which the write returns (`announce_on`, `channel_subject_of`) |
| An append, a slot added, a reveal                                                                 | The clip its SQL function returns, read under the lock                                                       |

A device that hasn't joined the new channels yet hears of the write at its next load, as it joins
them.

## Keys

An encrypted clip changes its key, or gains a way to open it, by a write of its own, never by a
save.

### Adding a slot

`POST /api/clip/key-slots` adds a way to open the clip's key. It moves the version on, so a load
shows the slot.

| Conditional on              | Field         | Refusal                                          |
| --------------------------- | ------------- | ------------------------------------------------ |
| The key the slot wraps      | `expectKeyId` | `409 encryption` under another key               |
| Burn-after-read             |               |                                                  |
| Room for a slot of its kind |               | `409 keySlotsFull`                               |
| Its slot id being new       |               | `409 slotTaken` when the id is another request's |

A retry that finds its first copy's record under the clip's lock gets the clip as it is now in its
response.

### A rekey

`POST /api/clip/key` gives the clip a new key, keys an unencrypted clip, or turns an encrypted one
unencrypted. It sends the clip's whole text sealed under the new key.

| Conditional on                                                          | Field                                                     | Refusal                                                                                           | What the device does next                               |
| ----------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| The key it replaces                                                     | `expectKeyId`                                             | `409 encryption`                                                                                  | See [Refusals](#refusals)                               |
| The slots it replaces                                                   | `expectSlotIds`                                           | `409 slotsChanged` once a slot was added or revoked since                                         | Loads the clip and decides again what the new key keeps |
| The version the text was sealed at                                      | `baseVersion`                                             | `409 stale`, with no catch-up                                                                     | Loads the clip and seals it again                       |
| The clip's live files, pending ones included                            | Each one's key wrapped again under the new key            | `409 filesChanged` unless the new key names exactly those files                                   |                                                         |
| The clip's read-only and write-only links at that version               | `links`: one new link in place of each, of the same kinds | `409 linksChanged` otherwise                                                                      | Loads the clip and gives its links new ones again       |
| The clip holding no entry a write-only link sent into it                |                                                           | `409 entriesPending`                                                                              | Merges or drops the entries first                       |
| When it turns encryption on or off: no live file, pending ones included |                                                           | `409 filesBlockEncryption`, whatever the request sends (`clips_encryption_changes_without_files`) | Removes the files first                                 |
| Burn-after-read                                                         |                                                           |                                                                                                   |                                                         |

- The slots are asked before the version, because adding or revoking a slot moved the version too.
- An entry sealed to the old key's entry key would open under no key after the rekey. That is why
  a clip holding entries refuses it.
- The links the rekey sends replace the clip's links in the same transaction.

No other write changes a clip's key (`update_clip_at_version` refuses its columns):

- A save that names an existing clip (`mustExist`) and sends `encrypted` is refused (400).
- A create that sends a key and finds the name taken saves its text alone, over no version, as any
  create that finds the name taken does ([Text: merging](#text-merging)). Under another key that
  save is refused: `409 encryption`, or `403 keyRequired` without the proof of that clip's key.

## Links

A clip's read-only and write-only links change by writes of their own. They move the version on,
so a load shows them.

### Giving a link

`POST /api/clip/links`.

| Conditional on                                                                                                                   | Refusal                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Burn-after-read and the clip's key                                                                                               | Both return "changed": checked again, and refused once the clip's creator may no longer give one |
| The id its device chose being none of the ids of the clip's links                                                                | `409 linkTaken`                                                                                  |
| The link it replaces still being the clip's, of that kind                                                                        | `409 linksChanged`                                                                               |
| When it replaces none: the clip holding fewer than the site's limit for its kind (`CLIP_MAX_READ_LINKS`, `CLIP_MAX_WRITE_LINKS`) | `409 linksFull`                                                                                  |
| Its secret being in the clip's form, as written or sealed                                                                        | `409 encryption`                                                                                 |

- A link given in place of another takes that link's place in the order given.
- A retry that finds its first copy's record under the clip's lock gets that copy's link, and the
  clip's links as they are now.
- A clip that burns after reading holds no links, whatever a request was authorized against.

### Turning a link off

`DELETE /api/clip/links/[linkId]` is conditional on burn-after-read and the clip's key. It is done
when the link is already off, so it carries no `Idempotency-Key`. Only a request that takes a link
off moves the version on and tells the clip's devices.

### Links dropped with a change

A clip that turns burn-after-read, or changes its key, drops its links, however the change is made
(`clips_drop_links`). A rekey then adds the links it sends in their place.

## Entries

An entry is what a write-only link's holder sends into a clip. It is kept apart from the clip's
text (`clip_entries`) until a device that may edit the clip merges it.

### Sending an entry

`POST /api/clip/by-link/entries`.

| Conditional on                                                                 | Refusal                                                                                  |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| The clip still holding the link, and burn-after-read                           | Both return "changed": the link is read again, and refused `404 linkGone` once it is off |
| The key the entry was sealed to, or none                                       | `409 encryption`                                                                         |
| Room for it: `MAX_PENDING_ENTRIES` entries, `MAX_PENDING_ENTRY_BYTES` together | `409 entriesFull`                                                                        |

- It moves no version and renews nothing. So a link's holder can neither keep a clip alive nor
  make a save of its text stale.
- A retry is answered as sent from its record, by the key alone.

### Merging entries

Merging rides the append that stores the update merging them (`PUT /api/clip`, `entries`).

1. The append names the entries it read: those up to one entry, and how many.
2. It takes them from the clip in the same transaction.
3. Once another device took any of them, it is refused `409 entriesChanged` and stores nothing.

Entries only ever go oldest first, so the count says whether they are still the ones read, and an
entry is merged once. A device builds the update apart from the text it shows, and merges it into
that text only once the append committed.

An encrypted clip's entry is opened with the secrets of the links the clip held as the entries
were read, in one read (`find_clip_entries`). An entry that none of those links sent merges nothing
and is taken with the rest ([Links](links.md#an-entry-opens-only-as-one-a-links-holder-sent)).

### Dropping entries

`DELETE /api/clip/entries` names the entries it read the same way, and is also conditional on
burn-after-read and on the clip's key. It carries no `Idempotency-Key`: a copy that finds the
entries gone (`409 entriesChanged`) reads the clip's entries again, like any other request refused
so.

### Entries and a rekey

A rekey is refused while the clip holds entries (`409 entriesPending`, [A rekey](#a-rekey)).

## Reveal

A reveal burns the clip only under the key the reader opened it with: its passphrase's key or its
secret link's (`expectKeyId`). `burn_on_reveal` compares it under the row lock. A key changed since is
refused (`409 encryption`), and nothing is deleted.

The burn keeps when the clip's files go (`files_deleted_after`). So the reader's retried request
gets links that end with the files.

## Writes sent again

These writes carry the standard `Idempotency-Key` header, the same on every copy: a create, a
change of burn-after-read, expiry or encryption, a key slot added, a rekey, a link given, an entry
sent, a delete, a reveal, and a file registration. That is every write except a text save, a link
turned off, entries dropped, and a file confirmed or removed. The server refuses each of these
writes sent without the header (400), except a save (`PUT /api/clip`: a create, a change of
burn-after-read), which serves text saves too and carries out one sent without it as new.

- **Server.** It stores the key with the change, in the same transaction (`clip_requests`, for 24
  hours; a reveal's for as long as its files can be fetched), with which write it was. A route
  replays only a record of its own kind of write. A retry gets the same response,
  built from the clip as it is now (`replayed: true` on a save). A refusal is checked against the
  stored keys again, since a copy may have committed meanwhile. So every keyed write is
  conditional on something its first copy changes, and a copy checked before the first committed
  is refused by it:

  | Keyed write           | Conditional on                                                       |
  | --------------------- | -------------------------------------------------------------------- |
  | A create              | The name being free                                                  |
  | A change of a setting | Its setting's count (an expiry change must name `baseExpiryVersion`) |
  | A slot or link added  | Its record under the clip's lock                                     |
  | A rekey               | The clip's version and key                                           |
  | A delete or reveal    | The clip existing                                                    |

  A retry of a change of a clip's key (a slot added, a rekey) gets the response the clip's creator
  would get, whatever key the clip has now. The write was carried out proving the key it replaced,
  and its device takes the new key only with the response. The response holds only what the
  creator reads without the key.

- **Browser.** A write that gets no response, none in time, a server error or a rate limit is
  retried unchanged until the server responds to it for good (`sendUntilAnswered` in
  `@copypaste/client/outbox`), for 23 hours (a reveal for 9 minutes). After that a copy could be
  taken for a new write. A create that committed but whose response never got back (its tab closed
  first, or 23 hours passed) leaves the clip behind, owned, under a name no one saw, until it
  expires.
- **No key needed.** Some writes change nothing the second time:
  - Confirming an upload changes nothing once the first confirmation is recorded, even when both
    found the upload pending. Each copied the upload to a key of its own, and only the first copy's
    key is recorded. A confirmation whose response is lost keeps its copy, which may be the file's
    now. Its tombstone deletes the copy if not.
  - A removal that finds the file gone takes it as removed. So does a link turned off.
  - A failed upload withdraws its registration the same way, retrying until the server responds
    for good, so it never keeps its file slot for long.
- **Files.** Two copies of one file registration never both register a file: the database checks
  the key under the clip's lock.

A load settles nothing: the server may still take a copy after it.

Every keyed write takes an `IdempotencyKey`, a type only `sendUntilAnswered` mints, so none is
sent around it. Text saves carry no key and have their own mechanism: `saveId`, `besideSaveId`
and CRDT merges ([This tab's own saves](#this-tabs-own-saves)).

### The tab's outbox

The clip page sends these writes through its tab's outbox (`ClipInTab`), one lane per kind. A
language switch mounts a new page while the old page's saves still run. Every page of the tab sees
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
(`ClipRef`):

- a save (`mustExist`) names it in the body, as `baseCreatedAt`;
- any other change names it in the `x-clip-created-at` header.

A request that names none is refused (400), and a body that names none doesn't compile
(`SaveClipRequest`'s type). The page sends a change only from a doc that took the clip
(`clipTakenBase`). Otherwise a text save loads the clip first.

A `stale` refusal carries `catchUp` when the device is allowed the text and the clip is still under
the key the device saved with. `catchUp` holds the last snapshot a whole save sent (`crdt_snapshot`, up to 64 KB) and the
updates stored on top of it. A device whose document holds that snapshot merges and saves again
without a load. Any other device loads the clip first. After three refusals in a row the device
backs off like any failed save, and never gives the text up.

## Files and the cleanup

An upload goes through these steps, in time order. A tombstone is a row in `storage_gc` that names
an object the cleanup deletes once the tombstone falls due.

1. **Register.** Registering an upload is atomic. It counts toward the file limit, and toward the
   site's file storage where it has a limit (`FILE_STORAGE_LIMIT_MB`, `file_storage_bytes`). The storage counted is
   every confirmed file's row, and every object queued and not yet deleted, by the most it may
   hold (`storage_gc.size`). So a file removed counts until its object is deleted and forgotten.
   That count is kept as it goes: each statement on `clip_files` or `storage_gc` adds a row of what
   it changed to `stored_bytes`, which registrations and the cleanup fold into one
   (`fold_stored_bytes`, passing over rows another fold holds), and the cleanup corrects for any
   write that bypassed those triggers (`correct_stored_bytes`). What the site sent today is kept as
   it goes too (`site_reads`), in 16 rows picked by the address's budget. A load holds its row until
   it commits, so loads from addresses that share a row wait on one another, never in a cycle: each
   takes it after the clip's lock, and nothing after it but a reveal's burn of that clip.
   It spends the upload's size, and its rows, from its address's budgets for the day
   (`spend_address_budget`), refused past either with nothing registered.
   The clip's row lock orders registrations to one clip. A lock every registration takes after it
   (`pg_advisory_xact_lock`) orders those to different clips. So two registrations can't both take
   the last of the room. The registration gives the upload a deadline (`confirm_by`, 30 minutes).
   It also queues a tombstone for the key its link writes, which stays whatever happens. That
   tombstone falls due once an upload begun by the deadline can no longer complete
   (`UPLOAD_LANDS_WITHIN_SECONDS`, a day later, as the store checks a link only as an upload
   starts).
2. **Upload.** The browser writes the object through the link. The file's row is still pending and
   names no object: deleting the row queues nothing.
3. **Confirm.** Each confirmation queues a tombstone for a key of its own
   (`begin_clip_file_copy_as_authorized`). That tombstone falls due at the upload's deadline, or
   once a copy begun at the confirmation can no longer complete (`COPY_LANDS_WITHIN_SECONDS`, as a
   store may finish a copy after the request gave up), whichever is later.
4. **Copy.** The confirmation copies the upload to its own key. If the file is still pending under
   the row lock, it records that key as the file's and lifts that key's tombstone. A file once
   confirmed is never written again.
5. **Cleanup.** A copy no confirmation records is deleted by its own confirmation, and its
   tombstone forgotten. The exception is a copy the store didn't respond to, which the store may
   finish after the deletion: its tombstone stays queued until it falls due. The upload's own
   tombstone always stays, so an abandoned upload is cleaned up too.

A confirmation that finds the upload, or its copy, larger than the site stores removes the file
only while it is still pending (`remove_pending_clip_file_as_authorized`). A file that a racing
confirmation stored meanwhile is kept, and returned as stored.

The cleanup claims each object it deletes under its tombstone's lock, skipping one a confirm
holds. A confirm that finds its copy's tombstone claimed or gone is refused (`uploadExpired`),
even within its deadline, because the copy may already be deleted.

Confirming gives a file its expiry (`expires_at`, the site's `fileLifetimeDays` from then). Past
it, the file is gone to every request, like an expired clip:

- loads leave it out (`clip_files_of`);
- it no longer counts toward the file limit or blocks an encryption change (`clip_file_is_live`);
- the cleanup deletes its row, which queues its object.

Nothing moves the clip's version or is announced when a file expires. Each page counts down to the
expiry it was told and shows the file as deleted then (`useExpiredFiles`), and a load no longer
lists it.

## What a person sees

No text is given up to a refusal. Text that can't merge, or that a closed editor or an
encryption change leaves behind, is offered to copy ([Saving](saving.md)).

## Where the code is

- The client's side: `packages/react/src/pages/clip/model/text` (`text-saver.ts`,
  `text-appender.ts`, `refused-save.ts`, `server-record.ts`).
- The server's side: `packages/server/src/clip-save.ts` and the SQL functions.
