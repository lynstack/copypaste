# Saving

**The user's text is never lost.** A failed save keeps the text and retries. A clip that expires
or is deleted while open stays readable on screen.

## Autosave

- Typing saves after a short pause, one request at a time. The first save creates the clip.
- When the tab is hidden or closed, the pending save is sent at once with `keepalive`, so it
  survives the page going away. If a save is already in flight, the newest text goes beside it
  (`besideSaveId`, see [Concurrency](concurrency.md#this-tabs-own-saves)).
- `keepalive` requests in flight stay under the browsers' 64 KiB cap together; a save past it
  goes as a normal request.
- While text is unsaved, closing the tab asks first.

## Retries

- A save that failed for a reason that may pass (offline, a timeout, a rate limit, a server
  error) is retried with backoff, and again on reconnect, until it is saved, even after leaving
  the editor.
- It never retries sooner than the server's `Retry-After` (capped at 5 minutes), unless the page
  is going away or the user asks.
- Any other refusal stops the retries and says why.

## Too much text

Text over the clip's limit isn't sent. The editor says so and offers to move it into an attached
file; saving resumes once the text fits. A paste that would go over the limit is attached as a
file instead.

Only the saving device checks the limit, since the server can't read an encrypted clip's merged
text. So two devices appending at once can take a clip past it: nothing is lost, and saving
resumes once the text is trimmed. The cap on the stored state (`MAX_STORED_CRDT_STATE_BYTES`)
still bounds it.

## Characters no clip can store

Postgres's `text` holds no NUL and no lone half of a UTF-16 surrogate pair (`isStorableText` in
`@copypaste/core/text-size`). The API refuses a text holding one with 400 (`unstorableText`), and a
file name holding one as invalid (400, no code). The editor and the home form write each one typed
or pasted as U+FFFD (`replaceUnstorableText`). The CLI refuses, before it sends anything, input
holding one or not UTF-8, as a binary file to upload instead (`textFrom`); a file name it reads from
the command line can't hold one, as Node takes it. The rule holds for encrypted clips too, whose
text is stored as plaintext once encryption is turned off.

An append is a Yjs update the server stores as it came (sealed, for an encrypted clip), so a NUL
from another client still reaches the text; Yjs's own encoding replaces half a pair. Before any
whole save (a fold, deleting stored text, an encryption change), the page and the CLI remove each
such character from the doc (`removeUnstorable` in `@copypaste/crdt/text-state`), an edit of their
own every device merges, sent with that save: the page's removal (`SAVE_REMOVED`) schedules no save
of its own, and a save that fails leaves it to the next: autosave's retry, or `saveIfUnsaved` after
a fold or a change of encryption. Both say so: the page in a notice on every page of the tab
(`ClipInTab.say`, as the page that saved may be closing), the CLI on standard error once saved. A
removal, unlike an inserted mark, merges into one when two devices make it at once, and a NUL shows
nothing to lose. A copy into a new clip sends its text without them (`removeUnstorableText`), and
the page that shows the copy next says so (`ClipInTab.holdNewsFor`, for that clip only).

## Surviving a discarded tab

A phone may discard a background tab without asking. So while the page is hidden, whatever the
tab would lose (the document with its unsaved text, and text offered to copy) is also kept in
the tab's `sessionStorage`, and dropped once the page shows again (`DraftKeeper`).

- On an encrypted clip, it is stored only sealed under the clip's key, never as plaintext.
- Text typed while the clip was unencrypted stays plaintext, even once another device encrypts it,
  but not once this tab does.
- Only this tab can read it. So closing the tab (which asks first while text is unsaved), or a
  browser that refuses storage, loses the unsaved text.

A write-only link's page keeps the text typed and not sent the same way (`useUnsentText`), for a
link that says its clip isn't encrypted: its holder has no key to seal it under, so text meant for
an encrypted clip stays in the tab's memory alone, and a discarded tab loses it.

The tab's next load merges the kept document into the same clip (by its creation time) and saves
it. Anywhere else (a clip deleted, burned or made again under the name since, or text that grew
from another seed) it offers the kept text to copy instead. A sealed draft keeps a copy of the
slots of the key it was sealed under, so a key the clip no longer uses still opens it: through the
slot the tab's key was opened through, when the clip's new key kept it (offered to copy at once),
else in a banner asking for that key's passphrase. Those under a key only secret links open wait
for one: once the link's clip has ended (or was never created), the ended screen offers to copy
those the link's secret opens; others aren't offered again, as no passphrase opens them.

## Merging without a shared state

Edits from several devices merge by their CRDT only while their texts grew from the same seed.
Text saved without its CRDT state (once the state passes 2 MB) starts a new one, and empties the
undo history. Text other devices had sent the saving device but not saved yet becomes its own, so
a device that pastes back the copy it is offered doubles it. Text another device hadn't saved
yet is merged by a three-way text merge instead, line by line and then word by word (`mergeText`):

- where both devices changed the same part, the newer text stays, and the device's own
  text there is offered to copy;
- a merge that can't finish within 200 ms (`MERGE_TIME_LIMIT_MS`) gives up and offers all of the
  device's unsaved text.

## What a person sees

| Situation                           | What happens                                               |
| ----------------------------------- | ---------------------------------------------------------- |
| Offline, or the server fails        | The status says so; the text stays and is retried          |
| Text can't merge                    | It is offered to copy                                      |
| Another device turned on encryption | Unsaved text is offered; the document merges once unlocked |
| The clip turned burn-after-read     | It shows sealed, and the unsaved text is offered           |
| The clip expired or was deleted     | Its text stays on screen                                   |
